import { and, eq, gt, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashString } from "./rng";
import { berlinDay } from "./time";
import { profileUrlFor } from "./profile";
import {
  ProviderError, type LinkedInProvider, type Profile, type ProviderEvent, type Relation, type SentInvitation,
} from "./provider";

const { leads, messages } = schema;

const FIRST_M = ["Jens", "Thomas", "Michael", "Stefan", "Andreas", "Frank", "Markus", "Klaus", "Peter", "Jürgen", "Matthias", "Ralf", "Kai", "Holger"];
const FIRST_W = ["Anna", "Sabine", "Petra", "Claudia", "Julia", "Katrin", "Susanne", "Nicole", "Birgit", "Silke"];
const FIRST_X = ["Kim", "Alex", "Robin", "Sascha"];
const LAST = ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann",
  "Koch", "Richter", "Klein", "Wolf", "Neumann", "Schwarz", "Braun", "Zimmermann", "Hartmann", "Krüger", "K.", "Lange, MBA"];
const COMPANIES = ["Hansa Antriebstechnik GmbH", "Nordwerk Maschinenbau", "Elbe Fördertechnik", "Weser Großhandel KG", "Alster Technikhandel", "Bauer Sanitär Großhandel"];
const ROLES = ["Geschäftsführer", "Leiter Vertrieb", "Head of Sales", "Leiter Einkauf", "Inhaber", "Prokurist"];
const REPLIES = [
  "Ja, gerne.", "Ja", "Danke für die Nachricht. Eher Bestandskunden, aber schicken Sie mir gern den Leitfaden.",
  "Kein Interesse, bitte keine weiteren Nachrichten.", "Spannende Frage. Lassen Sie uns gern kurz telefonieren.",
];

/** Erfundenes Profil, immer gleich für dieselbe ID */
export function fakeProfile(providerId: string): Profile {
  const h = hashString(providerId);
  const kind = h % 10;
  const firstName = kind < 6 ? FIRST_M[h % FIRST_M.length] : kind < 9 ? FIRST_W[(h >>> 3) % FIRST_W.length] : FIRST_X[(h >>> 5) % FIRST_X.length];
  const lastName = LAST[(h >>> 7) % LAST.length];
  const company = COMPANIES[(h >>> 11) % COMPANIES.length];
  const publicId = `${providerId.toLowerCase()}`;
  return {
    providerId, publicId, firstName, lastName, company,
    companyProviderId: `SIMCO${(h >>> 11) % COMPANIES.length}`,
    headline: `${ROLES[(h >>> 13) % ROLES.length]} bei ${company}`,
    profileUrl: profileUrlFor(publicId),
    hasPhoto: (h >>> 17) % 10 !== 0,
    openProfile: (h >>> 19) % 4 === 0,
  };
}

/** Wann (und ob) eine Einladung im Simulator angenommen wird */
export function simAcceptedAt(providerId: string, invitedAt: Date): Date | null {
  const h = hashString(`${providerId}:accept`);
  if (h % 100 >= 45) return null;
  return new Date(invitedAt.getTime() + (2 + (h % 46)) * 3600_000);
}

/** Wann (und ob) die Person im Simulator auf Nachricht 1 antwortet */
export function simReply(providerId: string, message1At: Date): { at: Date; text: string } | null {
  const h = hashString(`${providerId}:reply`);
  if (h % 100 >= 20) return null;
  return { at: new Date(message1At.getTime() + (1 + (h % 40)) * 3600_000), text: REPLIES[(h >>> 4) % REPLIES.length] };
}

/**
 * Simuliertes LinkedIn. Sendet nichts nach außen. Antworten und Annahmen
 * entstehen nach festen Regeln aus den Daten in der eigenen Datenbank.
 */
export class SimulatedProvider implements LinkedInProvider {
  readonly live = false;
  constructor(private accountId: number, private now: () => Date = () => new Date()) {}

  private failIfConfigured() {
    const f = process.env.SIM_FAILURE;
    if (f === "restricted") throw new ProviderError("restricted", "Simuliert: LinkedIn hat das Konto eingeschränkt");
    if (f === "credentials") throw new ProviderError("credentials", "Simuliert: Verbindung abgebrochen");
  }

  async profileViewers(limit: number): Promise<Profile[]> {
    const day = berlinDay(this.now());
    const n = hashString(`${this.accountId}:${day}`) % 4;
    return Array.from({ length: Math.min(n, limit) }, (_, i) => fakeProfile(`SIMV${day.replaceAll("-", "")}${i}A${this.accountId}`));
  }

  async search(searchUrl: string, cursor: string | null) {
    const page = Number(cursor ?? 0);
    if (page >= 30) return { profiles: [], cursor: null };
    const base = hashString(searchUrl).toString(36);
    const profiles = Array.from({ length: 10 }, (_, i) => fakeProfile(`SIM${base}P${page}N${i}A${this.accountId}`));
    return { profiles, cursor: String(page + 1) };
  }

  async visit(id: string): Promise<Profile> {
    this.failIfConfigured();
    const [lead] = await db.select().from(leads).where(and(eq(leads.accountId, this.accountId), eq(leads.providerId, id)));
    const p = fakeProfile(id);
    return { ...p, isRelation: lead?.status === "vernetzt" && !!lead.connectedAt, invitationPending: lead?.status === "eingeladen" };
  }

  async follow(): Promise<void> {
    this.failIfConfigured();
  }

  async likeLatestPost(providerId: string): Promise<boolean> {
    this.failIfConfigured();
    return hashString(`${providerId}:post`) % 10 < 7;
  }

  async followCompany(): Promise<void> {
    this.failIfConfigured();
  }

  async invite(providerId: string) {
    this.failIfConfigured();
    return { invitationId: `SIMINV-${providerId}` };
  }

  async sentInvitations(): Promise<SentInvitation[]> {
    const now = this.now();
    const rows = await db.select().from(leads).where(and(
      eq(leads.accountId, this.accountId), eq(leads.status, "eingeladen"), isNotNull(leads.invitationId), isNotNull(leads.invitedAt),
    ));
    return rows
      .filter((l) => {
        const acc = l.providerId ? simAcceptedAt(l.providerId, l.invitedAt!) : null;
        return !acc || acc > now;
      })
      .map((l) => ({ invitationId: l.invitationId!, providerId: l.providerId, publicId: l.publicId, sentAt: l.invitedAt }));
  }

  async cancelInvitation(): Promise<void> {
    this.failIfConfigured();
  }

  async relations(limit: number): Promise<Relation[]> {
    const now = this.now();
    const rows = await db.select().from(leads).where(and(
      eq(leads.accountId, this.accountId), inArray(leads.status, ["eingeladen"]), isNotNull(leads.providerId), isNotNull(leads.invitedAt),
    ));
    return rows
      .map((l) => ({ l, at: simAcceptedAt(l.providerId!, l.invitedAt!) }))
      .filter((x): x is { l: typeof x.l; at: Date } => !!x.at && x.at <= now)
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, limit)
      .map(({ l, at }) => ({ providerId: l.providerId!, publicId: l.publicId, connectedAt: at }));
  }

  async hasConversation(providerId: string): Promise<boolean> {
    const rows = await db.select({ id: messages.id }).from(messages)
      .innerJoin(leads, eq(messages.leadId, leads.id))
      .where(and(eq(leads.accountId, this.accountId), eq(leads.providerId, providerId))).limit(1);
    return rows.length > 0;
  }

  async repliedSince(providerId: string, _chatId: string | null, since: Date): Promise<boolean> {
    const rows = await db.select({ id: messages.id }).from(messages)
      .innerJoin(leads, eq(messages.leadId, leads.id))
      .where(and(eq(leads.accountId, this.accountId), eq(leads.providerId, providerId), eq(messages.direction, "rein"), gt(messages.sentAt, since)))
      .limit(1);
    if (rows.length) return true;
    const [lead] = await db.select().from(leads).where(and(eq(leads.accountId, this.accountId), eq(leads.providerId, providerId)));
    const r = lead?.message1At ? simReply(providerId, lead.message1At) : null;
    return !!r && r.at > since && r.at <= this.now();
  }

  async sendMessage(providerId: string, chatId: string | null) {
    this.failIfConfigured();
    return { chatId: chatId ?? `SIMCHAT-${providerId}`, messageId: `SIMMSG-${providerId}-${this.now().getTime()}` };
  }

  async sendInMail(providerId: string) {
    this.failIfConfigured();
    return { chatId: `SIMCHAT-${providerId}`, messageId: `SIMINMAIL-${providerId}-${this.now().getTime()}` };
  }

  /** Antworten, die im echten Betrieb per Webhook kämen */
  async pollEvents(since: Date): Promise<ProviderEvent[]> {
    const now = this.now();
    const rows = await db.select().from(leads).where(and(
      eq(leads.accountId, this.accountId), inArray(leads.status, ["nachricht1", "nachricht2", "inmail"]),
      isNull(leads.repliedAt), isNotNull(leads.providerId),
    ));
    const events: ProviderEvent[] = [];
    for (const l of rows) {
      const sentAt = l.message1At ?? l.inmailAt;
      if (!sentAt) continue;
      const r = simReply(l.providerId!, sentAt);
      if (r && r.at > since && r.at <= now) {
        events.push({
          type: "message", externalId: `SIMREPLY-${l.providerId}`, chatId: l.chatId ?? `SIMCHAT-${l.providerId}`,
          senderProviderId: l.providerId!, text: r.text, at: r.at,
        });
      }
    }
    return events;
  }
}
