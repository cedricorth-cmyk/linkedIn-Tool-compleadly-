/**
 * Probelauf: Zeigt, was ein Lauf jetzt tun würde, ohne etwas an LinkedIn zu senden
 * und ohne Daten zu ändern. Alles läuft in einer Datenbank-Transaktion, die am Ende
 * verworfen wird. Ist das Konto mit Unipile verbunden, liest der Probelauf echte Daten
 * (Profilbesucher, Suche, offene Einladungen, Chatverlauf), damit man sieht, wen ein echter Lauf träfe.
 * Gesendet, besucht oder gefolgt wird dabei nie.
 */
import { and, asc, eq, gt, inArray, isNotNull, max } from "drizzle-orm";
import { db, schema, withRollback } from "@/db";
import type { LinkedinAccount, RunAction } from "@/db/schema";
import { isLive } from "./providers";
import { profileUrlFor } from "./profile";
import type { LinkedInProvider, Profile, SentInvitation } from "./provider";
import { planManualRun, executeRun, type RunResult } from "./run";
import type { Approval } from "./approved";
import { SimulatedProvider } from "./simulator";
import { UnipileProvider, unipileConfigured } from "./unipile";
import { berlinDay } from "./time";

const { campaigns, leads, messages, logEntries, runs } = schema;

class DryRunProvider implements LinkedInProvider {
  readonly live = false;
  private n = 0;
  constructor(private account: LinkedinAccount, private sim: SimulatedProvider | null, private reader: UnipileProvider | null = null) {}

  async profileViewers(limit: number) {
    if (this.reader) return this.reader.profileViewers(limit);
    return this.sim ? this.sim.profileViewers(limit) : [];
  }
  async search(url: string, cursor: string | null) {
    if (this.reader) return this.reader.search(url, cursor);
    return this.sim ? this.sim.search(url, cursor) : { profiles: [], cursor };
  }
  async visit(id: string): Promise<Profile> {
    const [l] = await db.select().from(leads).where(and(eq(leads.accountId, this.account.id), inArray(leads.providerId, [id]))).limit(1)
      .then(async (r) => (r.length ? r : db.select().from(leads).where(and(eq(leads.accountId, this.account.id), eq(leads.publicId, id))).limit(1)));
    if (!l && this.sim) return this.sim.visit(id);
    return {
      providerId: l?.providerId ?? id, publicId: l?.publicId ?? null, firstName: l?.firstName ?? "?", lastName: l?.lastName ?? "",
      headline: l?.headline ?? null, profileUrl: l?.profileUrl ?? profileUrlFor(id), hasPhoto: l?.hasPhoto ?? true,
    };
  }
  async follow() {}
  async likeLatestPost(providerId: string) {
    return this.sim ? this.sim.likeLatestPost(providerId) : true;
  }
  async followCompany() {}
  async sendInMail(providerId: string) {
    return { chatId: `PROBE-${providerId}`, messageId: `PROBE-${++this.n}` };
  }
  async invite() {
    return { invitationId: `PROBE-${++this.n}` };
  }
  async sentInvitations(): Promise<SentInvitation[]> {
    if (this.reader) return this.reader.sentInvitations();
    const rows = await db.select().from(leads).where(and(eq(leads.accountId, this.account.id), eq(leads.status, "eingeladen"), isNotNull(leads.invitationId)));
    return rows.map((l) => ({ invitationId: l.invitationId!, providerId: l.providerId, publicId: l.publicId, sentAt: l.invitedAt }));
  }
  async cancelInvitation() {}
  async relations() {
    return [];
  }
  async hasConversation(providerId: string) {
    if (this.reader) return this.reader.hasConversation(providerId);
    const r = await db.select({ id: messages.id }).from(messages).innerJoin(leads, eq(messages.leadId, leads.id))
      .where(and(eq(leads.accountId, this.account.id), eq(leads.providerId, providerId))).limit(1);
    return r.length > 0;
  }
  async repliedSince(providerId: string, _chat: string | null, since: Date) {
    const r = await db.select({ id: messages.id }).from(messages).innerJoin(leads, eq(messages.leadId, leads.id))
      .where(and(eq(leads.accountId, this.account.id), eq(leads.providerId, providerId), eq(messages.direction, "rein"), gt(messages.sentAt, since))).limit(1);
    return r.length > 0;
  }
  async sendMessage(providerId: string, chatId: string | null) {
    return { chatId: chatId ?? `PROBE-${providerId}`, messageId: `PROBE-${++this.n}` };
  }
}

const STEP: Record<string, string> = {
  "Einladung gesendet": "Einladen", "Profil besucht": "Besuchen", Gefolgt: "Folgen", "Einladung zurückgezogen": "Zurückziehen",
  "Nachricht 1 gesendet": "Nachricht 1", "Nachricht 2 gesendet": "Nachricht 2", "Beitrag geliked": "Liken",
  "Unternehmensseite gefolgt": "Firma folgen", "InMail gesendet": "InMail", Hinweis: "Hinweis", Suche: "Suche",
};

export async function dryRun(account: LinkedinAccount, campaignId: number, now = new Date()) {
  const reader = account.unipileAccountId && unipileConfigured() ? new UnipileProvider(account.unipileAccountId, account.selfProviderId) : null;
  const sim = reader || isLive(account) ? null : new SimulatedProvider(account.id, () => now);
  const provider = new DryRunProvider(account, sim, reader);
  const { result, actions, previews, approval } = await withRollback(async () => {
    const [{ maxId }] = await db.select({ maxId: max(logEntries.id) }).from(logEntries);
    // Probelauf zeigt, was die Kampagne tun würde, auch wenn sie noch gestoppt ist (wird zurückgerollt)
    await db.update(campaigns).set({ active: true }).where(eq(campaigns.id, campaignId));
    const r = await planManualRun(account.id, campaignId, now);
    const result: RunResult | null = await executeRun(r.id, { provider, now: () => now, sleep: async () => {}, rng: Math.random, delayFactor: 0 });
    const entries = await db.select({ e: logEntries, first: leads.firstName, last: leads.lastName })
      .from(logEntries).leftJoin(leads, eq(logEntries.leadId, leads.id))
      .where(and(eq(logEntries.accountId, account.id), gt(logEntries.id, maxId ?? 0))).orderBy(asc(logEntries.id));
    const actions: RunAction[] = entries
      .filter(({ e }) => STEP[e.action])
      .map(({ e, first, last }) => ({ step: STEP[e.action], action: e.action, who: first ? `${first} ${last}` : "", detail: e.detail ?? undefined }));
    // Wortlaut der Nachrichten, die rausgehen würden
    const msgs = await db.select({ body: messages.body, kind: messages.kind, first: leads.firstName, last: leads.lastName })
      .from(messages).innerJoin(leads, eq(messages.leadId, leads.id))
      .where(and(eq(leads.accountId, account.id), inArray(messages.kind, ["nachricht1", "nachricht2", "inmail"]), eq(messages.sentAt, now)));
    const previews = msgs.map((m) => ({ step: m.kind === "nachricht1" ? "Nachricht 1" : m.kind === "nachricht2" ? "Nachricht 2" : "InMail", action: "Text", who: `${m.first} ${m.last}`, detail: m.body }));
    // Festhalten, wen der Probelauf bearbeitet hat: ein echter Lauf "genau so" darf nur diese Personen anfassen
    const touchedIds = [...new Set(entries.filter(({ e }) => STEP[e.action] && e.action !== "Hinweis" && e.leadId).map(({ e }) => e.leadId!))];
    const touched = touchedIds.length ? await db.select().from(leads).where(inArray(leads.id, touchedIds)) : [];
    const companyIds = entries.filter(({ e }) => e.action === "Unternehmensseite gefolgt" && e.leadId)
      .map(({ e }) => touched.find((l) => l.id === e.leadId)?.companyProviderId).filter((x): x is string => !!x);
    const [camp] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
    const approval: Approval = {
      fromRunId: 0,
      profiles: touched.filter((l) => l.providerId || l.publicId).map((l) => ({
        providerId: l.providerId ?? l.publicId!, publicId: l.publicId, firstName: l.firstName, lastName: l.lastName,
        headline: l.headline, profileUrl: l.profileUrl, hasPhoto: l.hasPhoto, source: l.source, companyProviderId: l.companyProviderId,
      })),
      companies: [...new Set(companyIds)],
      search: camp ? { searchIndex: camp.searchIndex, searchCursor: camp.searchCursor, searchExhaustedAt: camp.searchExhaustedAt } : undefined,
    };
    return { result, actions, previews, approval };
  });

  const [saved] = await db.insert(runs).values({
    accountId: account.id, campaignId, day: berlinDay(now), plannedAt: now, startedAt: now, finishedAt: new Date(),
    status: "probelauf", manual: true, summary: result?.summary ?? {}, details: [...actions, ...previews],
    error: result ? (result.reason ?? null) : "Gerade läuft ein anderer Lauf, bitte später erneut versuchen",
  }).returning();
  const [withApproval] = await db.update(runs).set({ approval: { ...approval, fromRunId: saved.id } }).where(eq(runs.id, saved.id)).returning();
  return withApproval;
}
