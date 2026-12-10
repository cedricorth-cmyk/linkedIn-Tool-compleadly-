/**
 * Ein Lauf: eine Kampagne an einem Tag, sechs Schritte wie in CompLeadly.
 *
 * 1. Profilbesucher einladen
 * 2. Zielgruppe besuchen und folgen
 * 3. Zielgruppe einladen (ohne Notiz)
 * 4. Alte offene Einladungen zurückziehen
 * 5. Nachricht 1 an neue Kontakte
 * 6. Nachricht 2, frühestens X Tage später, nur ohne Antwort
 *
 * Zwischen allen Aktionen liegen zufällige Pausen. Vor jeder Aktion wird geprüft,
 * ob das Konto pausiert wurde oder das Zeitfenster vorbei ist.
 */
import { and, asc, eq, gte, isNull, lte, or, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Campaign, Lead, LinkedinAccount } from "@/db/schema";
import { renderMessage } from "@/lib/salutation";
import { autoPause, handleIncomingMessage, syncRelations } from "./events";
import { guessGender } from "./gender";
import { delaySeconds, pickCount, remainingBudget, type DailyBudget } from "./limits";
import { log, usedSince } from "./log";
import { profileUrlFor } from "./profile";
import { ProviderError, type LinkedInProvider, type Profile } from "./provider";
import type { Rng } from "./rng";
import { berlinDay, berlinTime, startOfBerlinDay } from "./time";

const { leads, runs, linkedinAccounts, campaigns, messages, blocklist } = schema;

export type RunDeps = {
  provider: LinkedInProvider;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  rng: Rng;
  /** Faktor für die Pausen (1 = echte Pausen, im Simulator kleiner) */
  delayFactor: number;
};

class StopRun extends Error {}

let stopRequested = false;
/** Worker wird beendet: laufende Läufe hören bei der nächsten Aktion auf */
export function requestStop() {
  stopRequested = true;
}

export type RunResult = { status: "fertig" | "abgebrochen" | "uebersprungen"; summary: Record<string, number | string>; reason?: string };

export async function executeRun(runId: number, deps: RunDeps): Promise<RunResult | null> {
  const { provider, now, rng } = deps;

  // Lauf übernehmen (nur einer gleichzeitig je Konto)
  const [run] = await db.update(runs).set({ status: "laeuft", startedAt: now() })
    .where(and(eq(runs.id, runId), eq(runs.status, "geplant"))).returning();
  if (!run) return null;
  const busy = await db.select({ id: runs.id }).from(runs)
    .where(and(eq(runs.accountId, run.accountId), eq(runs.status, "laeuft"), ne(runs.id, run.id)));
  if (busy.length) {
    await db.update(runs).set({ status: "geplant", startedAt: null }).where(eq(runs.id, run.id));
    return null;
  }

  const [account] = await db.select().from(linkedinAccounts).where(eq(linkedinAccounts.id, run.accountId));
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, run.campaignId));
  const summary: Record<string, number> = {
    profilbesucherEingeladen: 0, besucht: 0, gefolgt: 0, eingeladen: 0, zurueckgezogen: 0,
    nachricht1: 0, nachricht2: 0, uebersprungen: 0, neueVernetzungen: 0,
  };

  const finish = async (status: RunResult["status"], reason?: string) => {
    await db.update(runs).set({ status, finishedAt: now(), summary, error: reason ?? null }).where(eq(runs.id, run.id));
    const text = Object.entries(summary).filter(([, v]) => v).map(([k, v]) => `${LABEL[k] ?? k} ${v}`).join(", ") || "keine Aktionen";
    await log({
      accountId: run.accountId, campaignId: run.campaignId, level: status === "abgebrochen" ? "warnung" : "info",
      action: status === "fertig" ? "Lauf beendet" : status === "abgebrochen" ? "Lauf abgebrochen" : "Lauf übersprungen",
      detail: reason ? `${reason}. ${text}` : text,
    });
    return { status, summary, reason };
  };

  if (!account || !campaign) return finish("uebersprungen", "Konto oder Kampagne fehlt");
  if (account.paused) return finish("uebersprungen", "Konto pausiert");
  if (!campaign.active) return finish("uebersprungen", "Kampagne gestoppt");

  await log({ accountId: account.id, campaignId: campaign.id, action: "Lauf gestartet", detail: `${campaign.name}${provider.live ? "" : " (Simulation)"}` });

  const s = campaign.settings;
  const windowEnd = berlinTime(run.day, s.window.end);
  const caps: DailyBudget = {
    invites: s.visitorInvites.max + s.invites.max,
    visits: s.visitFollow.max,
    messages: s.message1.max + s.message2.max,
  };
  const budget = remainingBudget(account.limits, account.rampStartedAt, now(), caps, await usedSince(account.id, startOfBerlinDay(now())));

  const ctx: Ctx = { account, campaign, deps, budget, summary, run, windowEnd, notes: new Set() };

  try {
    await stepVisitors(ctx);
    await stepVisitAndFollow(ctx);
    await stepInvite(ctx);
    await stepWithdraw(ctx);
    await checkpoint(ctx, false);
    summary.neueVernetzungen += await guarded(ctx, () => syncRelations(account, provider, now(), rng));
    await stepMessage1(ctx);
    await stepMessage2(ctx);
  } catch (e) {
    if (e instanceof StopRun) return finish("abgebrochen", e.message);
    const msg = (e as Error).message;
    await log({ accountId: account.id, campaignId: campaign.id, level: "fehler", action: "Fehler im Lauf", detail: msg });
    return finish("abgebrochen", msg);
  }
  return finish("fertig");
}

const LABEL: Record<string, string> = {
  profilbesucherEingeladen: "Profilbesucher eingeladen", besucht: "besucht", gefolgt: "gefolgt", eingeladen: "eingeladen",
  zurueckgezogen: "zurückgezogen", nachricht1: "Nachricht 1", nachricht2: "Nachricht 2", uebersprungen: "übersprungen",
  neueVernetzungen: "neue Vernetzungen",
};

type Ctx = {
  account: LinkedinAccount;
  campaign: Campaign;
  deps: RunDeps;
  budget: DailyBudget;
  summary: Record<string, number>;
  run: typeof runs.$inferSelect;
  windowEnd: Date;
  /** Hinweise, die nur einmal je Lauf ins Protokoll sollen */
  notes: Set<string>;
};

/** Vor jeder Aktion: pausiert? Zeitfenster vorbei? Dann zufällige Pause. */
async function checkpoint(ctx: Ctx, wait = true) {
  const [acc] = await db.select({ paused: linkedinAccounts.paused }).from(linkedinAccounts).where(eq(linkedinAccounts.id, ctx.account.id));
  if (stopRequested) throw new StopRun("Worker wird neu gestartet");
  if (acc?.paused) throw new StopRun("Konto wurde pausiert");
  if (!ctx.run.manual && ctx.deps.now() > ctx.windowEnd) throw new StopRun("Zeitfenster vorbei");
  if (wait) await ctx.deps.sleep(delaySeconds(ctx.deps.rng, ctx.account.limits) * 1000 * ctx.deps.delayFactor);
}

/** Fehler von LinkedIn: Bei Warnung, Einschränkung oder Verbindungsabbruch sofort pausieren. */
async function guarded<T>(ctx: Ctx, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ProviderError && e.pausesAccount) {
      await autoPause(ctx.account, e.message, ctx.deps.rng, ctx.deps.now());
      throw new StopRun(e.message);
    }
    throw e;
  }
}

async function note(ctx: Ctx, key: string, text: string) {
  if (ctx.notes.has(key)) return;
  ctx.notes.add(key);
  await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, level: "warnung", action: "Hinweis", detail: text });
}

export async function isBlocked(accountId: number, p: { providerId?: string | null; publicId?: string | null; profileUrl?: string | null }) {
  const conds = [];
  if (p.providerId) conds.push(eq(blocklist.providerId, p.providerId));
  if (p.publicId) conds.push(eq(blocklist.publicId, p.publicId));
  if (p.profileUrl) conds.push(eq(blocklist.profileUrl, p.profileUrl));
  if (!conds.length) return false;
  const rows = await db.select({ id: blocklist.id }).from(blocklist).where(and(eq(blocklist.accountId, accountId), or(...conds))).limit(1);
  return rows.length > 0;
}

async function findLeadByProfile(accountId: number, p: { providerId?: string | null; publicId?: string | null; profileUrl?: string }) {
  const conds = [];
  if (p.providerId) conds.push(eq(leads.providerId, p.providerId));
  if (p.publicId) conds.push(eq(leads.publicId, p.publicId));
  if (p.profileUrl) conds.push(eq(leads.profileUrl, p.profileUrl));
  if (!conds.length) return null;
  const [lead] = await db.select().from(leads).where(and(eq(leads.accountId, accountId), or(...conds))).limit(1);
  return lead ?? null;
}

/** Legt eine Person an oder findet sie. Bekannte Personen (aus jeder Kampagne) werden nicht doppelt angelegt. */
async function upsertLead(ctx: Ctx, p: Profile, source: "zielgruppe" | "profilbesucher"): Promise<{ lead: Lead; created: boolean }> {
  const existing = await findLeadByProfile(ctx.account.id, p);
  if (existing) return { lead: existing, created: false };
  const [lead] = await db.insert(leads).values({
    accountId: ctx.account.id, campaignId: ctx.campaign.id,
    firstName: p.firstName, lastName: p.lastName, gender: guessGender(p.firstName),
    headline: p.headline, company: p.company ?? null,
    profileUrl: p.profileUrl || profileUrlFor(p.publicId ?? p.providerId),
    providerId: p.providerId, publicId: p.publicId, hasPhoto: p.hasPhoto, source,
    status: p.isRelation ? "vernetzt" : p.invitationPending ? "eingeladen" : "neu",
    skipReason: p.isRelation ? "war schon vernetzt" : p.invitationPending ? "schon eingeladen" : null,
  }).onConflictDoNothing().returning();
  if (!lead) {
    const again = await findLeadByProfile(ctx.account.id, p);
    return { lead: again!, created: false };
  }
  return { lead, created: true };
}

/* ---------- 1. Profilbesucher einladen ---------- */
async function stepVisitors(ctx: Ctx) {
  const max = Math.min(ctx.campaign.settings.visitorInvites.max, ctx.budget.invites);
  if (max <= 0) return;
  let viewers: Profile[];
  try {
    viewers = await guarded(ctx, () => ctx.deps.provider.profileViewers(25));
  } catch (e) {
    if (e instanceof ProviderError && e.code === "not_supported") return note(ctx, "viewers", "Profilbesucher sind über die Schnittstelle nicht abrufbar");
    throw e;
  }
  let done = 0;
  for (const v of viewers) {
    if (done >= max) break;
    const { lead } = await upsertLead(ctx, v, "profilbesucher");
    if (!lead || lead.skipReason || !["neu", "besucht"].includes(lead.status)) continue;
    if (await isBlocked(ctx.account.id, lead)) {
      ctx.summary.uebersprungen++;
      continue;
    }
    if (ctx.campaign.settings.skipWithoutPhoto && !v.hasPhoto) {
      await db.update(leads).set({ skipReason: "kein Foto" }).where(eq(leads.id, lead.id));
      ctx.summary.uebersprungen++;
      continue;
    }
    await checkpoint(ctx);
    if (await invite(ctx, lead)) {
      done++;
      ctx.summary.profilbesucherEingeladen++;
    }
  }
}

async function invite(ctx: Ctx, lead: Lead): Promise<boolean> {
  if (!lead.providerId) return false;
  try {
    const { invitationId } = await guarded(ctx, () => ctx.deps.provider.invite(lead.providerId!));
    await db.update(leads).set({ status: "eingeladen", invitationId, invitedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "einladung", action: "Einladung gesendet", detail: `${lead.firstName} ${lead.lastName}` });
    ctx.budget.invites--;
    return true;
  } catch (e) {
    if (e instanceof ProviderError && (e.code === "already_done" || e.code === "not_found")) {
      await db.update(leads).set({ skipReason: e.code === "already_done" ? "schon eingeladen" : "Profil nicht gefunden" }).where(eq(leads.id, lead.id));
      return false;
    }
    throw e;
  }
}

/* ---------- 2. Besuchen und folgen ---------- */
async function stepVisitAndFollow(ctx: Ctx) {
  const s = ctx.campaign.settings;
  const n = pickCount(ctx.deps.rng, s.visitFollow.min, s.visitFollow.max, ctx.budget.visits);
  if (n <= 0) return;
  await fillFromSearch(ctx, n);

  const candidates = await db.select().from(leads).where(and(
    eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "neu"), isNull(leads.skipReason),
  )).orderBy(asc(leads.createdAt), asc(leads.id)).limit(n * 2);

  let done = 0;
  for (const lead of candidates) {
    if (done >= n) break;
    if (await isBlocked(ctx.account.id, lead)) {
      await db.update(leads).set({ status: "gesperrt" }).where(eq(leads.id, lead.id));
      ctx.summary.uebersprungen++;
      continue;
    }
    await checkpoint(ctx);
    let p: Profile;
    try {
      p = await guarded(ctx, () => ctx.deps.provider.visit(lead.providerId ?? lead.publicId ?? lead.profileUrl));
    } catch (e) {
      if (e instanceof ProviderError && e.code === "not_found") {
        await db.update(leads).set({ skipReason: "Profil nicht gefunden" }).where(eq(leads.id, lead.id));
        continue;
      }
      throw e;
    }
    const at = ctx.deps.now();
    const skipReason = p.isRelation ? "war schon vernetzt" : p.invitationPending ? "schon eingeladen"
      : s.skipWithoutPhoto && !p.hasPhoto ? "kein Foto" : null;
    await db.update(leads).set({
      status: p.isRelation ? "vernetzt" : p.invitationPending ? "eingeladen" : "besucht",
      visitedAt: at, hasPhoto: p.hasPhoto, providerId: p.providerId || lead.providerId, publicId: p.publicId ?? lead.publicId,
      headline: p.headline ?? lead.headline, skipReason,
    }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "besuch", action: "Profil besucht", detail: `${lead.firstName} ${lead.lastName}${skipReason ? ` (${skipReason})` : ""}` });
    ctx.budget.visits--;
    ctx.summary.besucht++;
    done++;
    if (skipReason) {
      ctx.summary.uebersprungen++;
      continue;
    }
    try {
      await guarded(ctx, () => ctx.deps.provider.follow(p.providerId || lead.providerId!));
      await db.update(leads).set({ followedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
      await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "folgen", action: "Gefolgt", detail: `${lead.firstName} ${lead.lastName}` });
      ctx.summary.gefolgt++;
    } catch (e) {
      if (e instanceof ProviderError && e.code === "not_supported") await note(ctx, "follow", "Folgen ist über die Schnittstelle nicht verfügbar, nur Besuch");
      else throw e;
    }
  }
}

/** Holt neue Personen aus der Zielgruppen-Suche, bis genug unbesuchte da sind (höchstens 3 Seiten je Lauf) */
async function fillFromSearch(ctx: Ctx, needed: number) {
  if (!ctx.campaign.searchUrl) return note(ctx, "nosearch", `Kampagne ${ctx.campaign.name}: keine Such-URL hinterlegt`);
  let cursor = ctx.campaign.searchCursor;
  for (let page = 0; page < 3; page++) {
    const open = await db.select({ id: leads.id }).from(leads)
      .where(and(eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "neu"), isNull(leads.skipReason))).limit(needed);
    if (open.length >= needed) return;
    if (ctx.campaign.searchExhaustedAt) return note(ctx, "exhausted", `Zielgruppe ${ctx.campaign.name} ist ausgeschöpft. Bitte neue Such-URL eintragen.`);
    await checkpoint(ctx);
    const res = await guarded(ctx, () => ctx.deps.provider.search(ctx.campaign.searchUrl!, cursor));
    for (const p of res.profiles) {
      if (await isBlocked(ctx.account.id, p)) continue;
      await upsertLead(ctx, p, "zielgruppe");
    }
    cursor = res.cursor;
    const exhausted = !res.cursor || res.profiles.length === 0;
    await db.update(campaigns).set({ searchCursor: cursor, searchExhaustedAt: exhausted ? ctx.deps.now() : null }).where(eq(campaigns.id, ctx.campaign.id));
    ctx.campaign.searchCursor = cursor;
    if (exhausted) {
      ctx.campaign.searchExhaustedAt = ctx.deps.now();
      return note(ctx, "exhausted", `Zielgruppe ${ctx.campaign.name} ist ausgeschöpft. Bitte neue Such-URL eintragen.`);
    }
  }
}

/* ---------- 3. Einladen ---------- */
async function stepInvite(ctx: Ctx) {
  const s = ctx.campaign.settings;
  const n = pickCount(ctx.deps.rng, s.invites.min, s.invites.max, ctx.budget.invites);
  if (n <= 0) return;
  // Erst einladen, wenn der Besuch mindestens 2 Std. her ist (wirkt natürlicher)
  const visitedBefore = new Date(ctx.deps.now().getTime() - 2 * 3600_000);
  const candidates = await db.select().from(leads).where(and(
    eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "besucht"), isNull(leads.skipReason), lte(leads.visitedAt, visitedBefore),
  )).orderBy(asc(leads.visitedAt)).limit(n * 2);
  let done = 0;
  for (const lead of candidates) {
    if (done >= n || ctx.budget.invites <= 0) break;
    if (await isBlocked(ctx.account.id, lead)) {
      await db.update(leads).set({ status: "gesperrt" }).where(eq(leads.id, lead.id));
      continue;
    }
    if (s.skipWithoutPhoto && !lead.hasPhoto) continue;
    await checkpoint(ctx);
    if (await invite(ctx, lead)) {
      done++;
      ctx.summary.eingeladen++;
    }
  }
}

/* ---------- 4. Zurückziehen ---------- */
async function stepWithdraw(ctx: Ctx) {
  const s = ctx.campaign.settings.withdraw;
  if (s.max <= 0) return;
  const cutoff = new Date(ctx.deps.now().getTime() - s.olderThanDays * 86400_000);
  const invitations = await guarded(ctx, () => ctx.deps.provider.sentInvitations());
  let done = 0;
  for (const inv of invitations) {
    if (done >= s.max) break;
    const lead = await findLeadByProfile(ctx.account.id, { providerId: inv.providerId, publicId: inv.publicId });
    const sentAt = inv.sentAt ?? lead?.invitedAt;
    if (!sentAt || sentAt > cutoff) continue;
    await checkpoint(ctx);
    await guarded(ctx, () => ctx.deps.provider.cancelInvitation(inv.invitationId));
    if (lead) await db.update(leads).set({ status: "zurueckgezogen", withdrawnAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
    await log({
      accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead?.id, kind: "rueckzug", action: "Einladung zurückgezogen",
      detail: `${lead ? `${lead.firstName} ${lead.lastName}` : inv.publicId ?? inv.invitationId}: älter als ${s.olderThanDays} Tage`,
    });
    done++;
    ctx.summary.zurueckgezogen++;
  }
}

/** Unmittelbar vor dem Senden: Ist die Person noch dran? (Antwort kann während des Laufs kommen) */
async function stillEligible(ctx: Ctx, leadId: number, status: Lead["status"]) {
  const [fresh] = await db.select().from(leads).where(eq(leads.id, leadId));
  if (!fresh || fresh.status !== status || fresh.repliedAt || fresh.skipReason) return null;
  if (await isBlocked(ctx.account.id, fresh)) return null;
  return fresh;
}

async function sendOnce(ctx: Ctx, lead: Lead, kind: "nachricht1" | "nachricht2", template: string) {
  const body = renderMessage(template, lead, ctx.account.senderName);
  // Erst eintragen, dann senden: Der eindeutige Index verhindert jede zweite Nachricht derselben Art
  const [reserved] = await db.insert(messages).values({ leadId: lead.id, direction: "raus", kind, body, sentAt: ctx.deps.now() })
    .onConflictDoNothing().returning();
  if (!reserved) return false;
  try {
    const res = await guarded(ctx, () => ctx.deps.provider.sendMessage(lead.providerId!, lead.chatId, body));
    const at = ctx.deps.now();
    await db.update(messages).set({ externalId: res.messageId || null, sentAt: at }).where(eq(messages.id, reserved.id));
    await db.update(leads).set(kind === "nachricht1"
      ? { status: "nachricht1", message1At: at, chatId: res.chatId || lead.chatId }
      : { status: "nachricht2", message2At: at, chatId: res.chatId || lead.chatId }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "nachricht", action: kind === "nachricht1" ? "Nachricht 1 gesendet" : "Nachricht 2 gesendet", detail: `${lead.firstName} ${lead.lastName}` });
    ctx.budget.messages--;
    return true;
  } catch (e) {
    await db.delete(messages).where(eq(messages.id, reserved.id));
    throw e;
  }
}

/* ---------- 5. Nachricht 1 ---------- */
async function stepMessage1(ctx: Ctx) {
  const s = ctx.campaign.settings.message1;
  const n = Math.min(s.max, ctx.budget.messages);
  if (n <= 0) return;
  const since = new Date(ctx.deps.now().getTime() - s.maxConnectionAgeDays * 86400_000);
  const candidates = await db.select().from(leads).where(and(
    eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "vernetzt"), isNull(leads.skipReason),
    isNull(leads.message1At), gte(leads.connectedAt, since),
  )).orderBy(asc(leads.connectedAt)).limit(n * 2);
  let done = 0;
  for (const c of candidates) {
    if (done >= n || ctx.budget.messages <= 0) break;
    const lead = await stillEligible(ctx, c.id, "vernetzt");
    if (!lead?.providerId) continue;
    // Nur wenn noch kein Nachrichtenverlauf besteht
    if (await guarded(ctx, () => ctx.deps.provider.hasConversation(lead.providerId!))) {
      await db.update(leads).set({ skipReason: "Verlauf vorhanden" }).where(eq(leads.id, lead.id));
      ctx.summary.uebersprungen++;
      continue;
    }
    await checkpoint(ctx);
    if (!(await stillEligible(ctx, lead.id, "vernetzt"))) continue;
    if (await sendOnce(ctx, lead, "nachricht1", ctx.campaign.message1)) {
      done++;
      ctx.summary.nachricht1++;
    }
  }
}

/* ---------- 6. Nachricht 2 ---------- */
async function stepMessage2(ctx: Ctx) {
  const s = ctx.campaign.settings.message2;
  const n = Math.min(s.max, ctx.budget.messages);
  if (n <= 0) return;
  const before = new Date(ctx.deps.now().getTime() - s.minDaysAfterMessage1 * 86400_000);
  const candidates = await db.select().from(leads).where(and(
    eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "nachricht1"), isNull(leads.skipReason),
    isNull(leads.repliedAt), isNull(leads.message2At), lte(leads.message1At, before),
  )).orderBy(asc(leads.message1At)).limit(n * 2);
  let done = 0;
  for (const c of candidates) {
    if (done >= n || ctx.budget.messages <= 0) break;
    const lead = await stillEligible(ctx, c.id, "nachricht1");
    if (!lead?.providerId || !lead.message1At) continue;
    // Sicherheitsabfrage direkt bei LinkedIn, falls ein Webhook verloren ging
    if (await guarded(ctx, () => ctx.deps.provider.repliedSince(lead.providerId!, lead.chatId, lead.message1At!))) {
      await handleIncomingMessage(ctx.account, {
        externalId: `CHECK-${lead.id}-${lead.message1At.getTime()}`, chatId: lead.chatId, senderProviderId: lead.providerId,
        text: "(Antwort bei LinkedIn gefunden, Text siehe LinkedIn)", at: ctx.deps.now(),
      });
      continue;
    }
    await checkpoint(ctx);
    if (!(await stillEligible(ctx, lead.id, "nachricht1"))) continue;
    if (await sendOnce(ctx, lead, "nachricht2", ctx.campaign.message2)) {
      done++;
      ctx.summary.nachricht2++;
    }
  }
}

/** Plant einen Testlauf sofort (Button in der Oberfläche) */
export async function planManualRun(accountId: number, campaignId: number, now = new Date()) {
  const [r] = await db.insert(runs).values({ accountId, campaignId, day: berlinDay(now), plannedAt: now, manual: true }).returning();
  return r;
}

