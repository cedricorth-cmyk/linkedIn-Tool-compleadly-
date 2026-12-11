/**
 * Reaktionen auf Ereignisse von LinkedIn: neue Nachricht, angenommene Einladung, Kontostatus.
 * Kommen im echten Betrieb als Unipile-Webhook, im Testbetrieb vom Simulator.
 */
import { and, eq, inArray, or } from "drizzle-orm";
import { db, schema } from "@/db";
import type { LinkedinAccount } from "@/db/schema";
import { log } from "./log";
import { sendMail } from "./notify";
import { isOptOut } from "./optout";
import { randInt, type Rng } from "./rng";
import type { LinkedInProvider } from "./provider";
import { fmtBerlin } from "./format";

const { leads, linkedinAccounts, messages, blocklist, webhookEvents, users, runs } = schema;

/** true, wenn das Ereignis neu ist (Webhooks können doppelt kommen) */
export async function firstTime(eventId: string): Promise<boolean> {
  const rows = await db.insert(webhookEvents).values({ id: eventId }).onConflictDoNothing().returning();
  return rows.length > 0;
}

/** Gibt ein Ereignis wieder frei, wenn seine Verarbeitung fehlgeschlagen ist */
export async function forgetEvent(eventId: string) {
  await db.delete(webhookEvents).where(eq(webhookEvents.id, eventId));
}

async function findLead(accountId: number, providerId: string | null, publicId?: string | null) {
  const conds = [];
  if (providerId) conds.push(eq(leads.providerId, providerId));
  if (publicId) conds.push(eq(leads.publicId, publicId));
  if (!conds.length) return null;
  const [lead] = await db.select().from(leads).where(and(eq(leads.accountId, accountId), or(...conds))).limit(1);
  return lead ?? null;
}

/** Sperrliste: dauerhaft nicht mehr anschreiben */
export async function addToBlocklist(accountId: number, lead: { id?: number; profileUrl: string; publicId?: string | null; providerId?: string | null; firstName?: string; lastName?: string }, reason: string) {
  await db.insert(blocklist).values({
    accountId, profileUrl: lead.profileUrl, publicId: lead.publicId ?? null, providerId: lead.providerId ?? null,
    name: lead.firstName ? `${lead.firstName} ${lead.lastName ?? ""}`.trim() : null, reason,
  }).onConflictDoNothing();
  if (lead.id) await db.update(leads).set({ status: "gesperrt" }).where(eq(leads.id, lead.id));
}

/** Neue Nachricht: Bei einer Antwort stoppt die Automatik für diese Person sofort. */
export async function handleIncomingMessage(account: LinkedinAccount, ev: {
  externalId: string; chatId: string | null; senderProviderId: string; selfProviderId?: string | null; text: string; at: Date;
}) {
  const self = ev.selfProviderId ?? account.selfProviderId;
  if (self && !account.selfProviderId) {
    await db.update(linkedinAccounts).set({ selfProviderId: self }).where(eq(linkedinAccounts.id, account.id));
  }
  // Eigene Nachrichten kommen ebenfalls als Ereignis, die zählen nicht als Antwort
  if (self && ev.senderProviderId === self) return { ignored: "eigene Nachricht" };

  const lead = await findLead(account.id, ev.senderProviderId);
  if (!lead) return { ignored: "unbekannte Person" };

  const inserted = await db.insert(messages).values({
    leadId: lead.id, direction: "rein", kind: "antwort", body: ev.text, sentAt: ev.at, externalId: ev.externalId,
  }).onConflictDoNothing().returning();
  if (!inserted.length) return { ignored: "schon verarbeitet" };

  const who = `${lead.firstName} ${lead.lastName}`;
  const firstReply = !lead.repliedAt;
  await db.update(leads).set({
    ...(lead.status !== "gesperrt" ? { status: "geantwortet" as const } : {}),
    repliedAt: lead.repliedAt ?? ev.at,
    replyHandledAt: null,
    chatId: lead.chatId ?? ev.chatId,
  }).where(eq(leads.id, lead.id));
  await log({ accountId: account.id, campaignId: lead.campaignId, leadId: lead.id, action: "Antwort erhalten", detail: `${who}: Automatik gestoppt` });

  if (isOptOut(ev.text)) {
    await addToBlocklist(account.id, lead, "Absage per Antwort (automatisch erkannt)");
    await log({ accountId: account.id, campaignId: lead.campaignId, leadId: lead.id, level: "warnung", action: "Gesperrt", detail: `${who}: Absage erkannt` });
  }
  return { leadId: lead.id, firstReply };
}

/** Angenommene Einladung */
export async function handleNewRelation(account: LinkedinAccount, rel: { providerId: string; publicId: string | null; at: Date }) {
  const lead = await findLead(account.id, rel.providerId, rel.publicId);
  if (!lead || !["neu", "besucht", "eingeladen", "zurueckgezogen"].includes(lead.status)) return false;
  await db.update(leads).set({ status: "vernetzt", connectedAt: rel.at, providerId: lead.providerId ?? rel.providerId })
    .where(eq(leads.id, lead.id));
  await log({ accountId: account.id, campaignId: lead.campaignId, leadId: lead.id, action: "Vernetzung angenommen", detail: `${lead.firstName} ${lead.lastName}` });
  return true;
}

/** Gleicht die neuesten Vernetzungen mit den offenen Einladungen ab (wenige Male am Tag) */
export async function syncRelations(account: LinkedinAccount, provider: LinkedInProvider, now: Date, rng: Rng) {
  const rels = await provider.relations(100);
  let n = 0;
  const pending = await db.select({ providerId: leads.providerId, publicId: leads.publicId }).from(leads)
    .where(and(eq(leads.accountId, account.id), inArray(leads.status, ["eingeladen", "zurueckgezogen"])));
  const ids = new Set(pending.flatMap((p) => [p.providerId, p.publicId]).filter(Boolean));
  for (const r of rels) {
    if (!ids.has(r.providerId) && !(r.publicId && ids.has(r.publicId))) continue;
    if (await handleNewRelation(account, { providerId: r.providerId, publicId: r.publicId, at: r.connectedAt })) n++;
  }
  // Nächster Abgleich in 3 bis 6 Stunden, zufällig
  const next = new Date(now.getTime() + randInt(rng, 180, 360) * 60_000);
  await db.update(linkedinAccounts).set({ nextRelationSyncAt: next }).where(eq(linkedinAccounts.id, account.id));
  return n;
}

/** Konto sofort pausieren (48 bis 72 Std.) und Bescheid geben */
export async function autoPause(account: LinkedinAccount, reason: string, rng: Rng, now = new Date()) {
  const hours = randInt(rng, 48, 72);
  const until = new Date(now.getTime() + hours * 3600_000);
  // Nach einer Warnung von LinkedIn startet die Steigerung der Limits neu (wieder ab den Startwerten)
  await db.update(linkedinAccounts).set({ paused: true, pausedUntil: until, pauseReason: `Automatisch: ${reason}`, rampStartedAt: until })
    .where(eq(linkedinAccounts.id, account.id));
  await db.update(runs).set({ status: "abgebrochen", finishedAt: now, error: `Auto-Pause: ${reason}` })
    .where(and(eq(runs.accountId, account.id), eq(runs.status, "geplant")));
  await log({ accountId: account.id, level: "fehler", action: "Automatisch pausiert", detail: `${reason}. Pause für ${hours} Std. bis ${fmtBerlin(until)}` });
  const [user] = await db.select().from(users).where(eq(users.id, account.userId));
  if (user) {
    await sendMail(user.email, `LinkedIn-Outreach pausiert: ${account.name}`,
      `Hallo ${user.name},\n\ndas Konto "${account.name}" wurde automatisch pausiert.\n\nGrund: ${reason}\nPause bis: ${fmtBerlin(until)}\n\nBitte prüfe LinkedIn, bevor du wieder startest. Fortsetzen geht jederzeit in der App unter Übersicht.\n`,
    ).catch(async (e) => log({ accountId: account.id, level: "fehler", action: "Meldung nicht zugestellt", detail: (e as Error).message }));
  }
  return until;
}

const STATUS_OK = ["OK", "RECONNECTED", "CREATION_SUCCESS", "SYNC_SUCCESS"];
const STATUS_BAD: Record<string, { status: "getrennt" | "eingeschraenkt"; reason: string }> = {
  CREDENTIALS: { status: "getrennt", reason: "LinkedIn-Verbindung abgebrochen (Anmeldung nötig)" },
  ERROR: { status: "getrennt", reason: "LinkedIn-Verbindung gestört" },
  STOPPED: { status: "getrennt", reason: "LinkedIn-Verbindung gestoppt" },
  RESTRICTED: { status: "eingeschraenkt", reason: "LinkedIn hat das Konto eingeschränkt" },
  DELETED: { status: "getrennt", reason: "LinkedIn-Verbindung gelöscht" },
};

export async function handleAccountStatus(account: LinkedinAccount, status: string, rng: Rng) {
  const s = status.toUpperCase();
  await db.update(linkedinAccounts).set({ lastStatusMessage: s }).where(eq(linkedinAccounts.id, account.id));
  if (STATUS_OK.includes(s)) {
    if (account.status !== "test") {
      await db.update(linkedinAccounts).set({ status: "verbunden" }).where(eq(linkedinAccounts.id, account.id));
    }
    await log({ accountId: account.id, action: "Verbindungsstatus", detail: s });
    return;
  }
  const bad = STATUS_BAD[s];
  if (!bad) {
    await log({ accountId: account.id, action: "Verbindungsstatus", detail: s });
    return;
  }
  if (account.status !== "test") {
    await db.update(linkedinAccounts).set({ status: bad.status }).where(eq(linkedinAccounts.id, account.id));
  }
  await autoPause(account, bad.reason, rng);
}
