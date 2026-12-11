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
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lte, or, ne, sql } from "drizzle-orm";
import { isStepKey, reduceForRepeat, stepOrder, SUMMARY_KEY, type StepKey } from "@/lib/step-order";
import { autoVisitCount } from "@/lib/auto-limits";
import { db, schema } from "@/db";
import type { Campaign, Lead, LinkedinAccount } from "@/db/schema";
import { renderMessage } from "@/lib/salutation";
import { autoPause, handleIncomingMessage, syncRelations } from "./events";
import { guessGender } from "./gender";
import { DEFAULT_WITHDRAW_PER_DAY, capByWeek, delaySeconds, pickCount, remainingBudget, todaysLimits, type DailyBudget } from "./limits";
import { countKindSince, log, usedSince } from "./log";
import { nameKey, profileUrlFor } from "./profile";
import { expandSearchUrls } from "@/lib/search-url";
import { ProviderError, type LinkedInProvider, type Profile } from "./provider";
import type { Rng } from "./rng";
import { berlinDay, berlinTime, startOfBerlinDay } from "./time";
import { killSwitch } from "./settings";
import { isSalesNavUrl } from "@/lib/search-links";
import { parseSource, sourceLabel } from "@/lib/lead-source";
import { IMPORT_SKIP_REASON } from "./compleadly-import";
import { NotApproved, isApproved, type Approval } from "./approved";
import { genderSkip, headlineSkip, messageSkip, profileSkip } from "./filters";
import { sendMail } from "./notify";

const { leads, runs, linkedinAccounts, campaigns, messages, blocklist } = schema;

export type RunDeps = {
  provider: LinkedInProvider;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  rng: Rng;
  /** Faktor für die Pausen (1 = echte Pausen, im Simulator kleiner) */
  delayFactor: number;
  /** Freigegebener Probelauf: nur diese Personen bearbeiten (siehe approved.ts) */
  approval?: Approval;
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
    nachricht1: 0, nachricht2: 0, uebersprungen: 0, neueVernetzungen: 0, geliked: 0, firmenGefolgt: 0, inmails: 0,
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
  if (await killSwitch()) return finish("uebersprungen", "Not-Aus aktiv");
  // Von Hand gestartete Läufe gehen auch bei gestoppter Kampagne (die Kampagne bleibt gestoppt)
  if (!campaign.active && !run.manual) return finish("uebersprungen", "Kampagne gestoppt");

  await log({ accountId: account.id, campaignId: campaign.id, action: "Lauf gestartet", detail: `${campaign.name}${run.onlyStep ? `, nur ${run.onlyStep}` : ""}${provider.live ? "" : " (Simulation)"}${deps.approval ? `, nur Personen aus Probelauf #${deps.approval.fromRunId}` : ""}` });

  const s = campaign.settings;
  const windowEnd = berlinTime(run.day, s.window.end);
  // Automatisches Tageslimit: die Kampagne begrenzt nicht, es gilt das Konto-Limit
  const BIG = 10_000;
  const caps: DailyBudget = {
    invites: s.visitorInvites.max + (s.auto?.einladen ? BIG : s.invites.max),
    visits: s.auto?.besuchen ? BIG : s.visitFollow.max,
    messages: (s.auto?.nachricht1 ? BIG : s.message1.max) + (s.auto?.nachricht2 ? BIG : s.message2.max) + (s.inmail?.max ?? 0),
  };
  const budget = remainingBudget(account.limits, account.rampStartedAt, now(), caps, await usedSince(account.id, startOfBerlinDay(now())));
  // Wochenlimit für Einladungen (rollierende 7 Tage, wie LinkedIn zählt)
  const usedWeek = await usedSince(account.id, new Date(now().getTime() - 7 * 86400_000));
  budget.invites = capByWeek(budget.invites, account.limits.invitesPerWeek, usedWeek.invites);

  const ctx: Ctx = { account, campaign, deps, budget, summary, run, windowEnd, notes: new Set() };

  try {
    // Schritte in der Reihenfolge der Kampagne; Funktionen dürfen mehrfach vorkommen
    let synced = false;
    const sync = async () => {
      if (synced) return;
      synced = true;
      await checkpoint(ctx, false);
      summary.neueVernetzungen += await guarded(ctx, () => syncRelations(account, provider, now(), rng));
    };
    // Von Hand für nur eine Funktion gestartet: nur dieser Schritt, mit denselben Tageslimits
    const only = run.onlyStep && isStepKey(run.onlyStep) ? run.onlyStep : null;
    for (const key of only ? [only] : stepOrder(campaign.settings)) {
      // Vor der ersten Nachricht: angenommene Einladungen abgleichen (neue Kontakte für Nachricht 1)
      if (key === "nachricht1" || key === "nachricht2") await sync();
      const used = summary[SUMMARY_KEY[key]] ?? 0;
      const stepCtx: Ctx = used ? { ...ctx, campaign: { ...campaign, settings: reduceForRepeat(key, campaign.settings, used) } } : ctx;
      await STEPS[key](stepCtx);
    }
    if (!only) await sync();
  } catch (e) {
    if (e instanceof StopRun || e instanceof NotApproved) return finish("abgebrochen", e.message);
    const msg = (e as Error).message;
    await log({ accountId: account.id, campaignId: campaign.id, level: "fehler", action: "Fehler im Lauf", detail: msg });
    return finish("abgebrochen", msg);
  }
  return finish("fertig");
}

const STEPS: Record<StepKey, (ctx: Ctx) => Promise<unknown>> = {
  profilbesucher: (c) => stepVisitors(c), besuchen: (c) => stepVisitAndFollow(c), inmail: (c) => stepInMail(c),
  einladen: (c) => stepInvite(c), zurueckziehen: (c) => stepWithdraw(c), nachricht1: (c) => stepMessage1(c),
  nachricht2: (c) => stepMessage2(c), liken: (c) => stepLikePosts(c), firmen: (c) => stepFollowCompany(c),
};

const LABEL: Record<string, string> = {
  profilbesucherEingeladen: "Profilbesucher eingeladen", besucht: "besucht", gefolgt: "gefolgt", eingeladen: "eingeladen",
  zurueckgezogen: "zurückgezogen", nachricht1: "Nachricht 1", nachricht2: "Nachricht 2", uebersprungen: "übersprungen",
  neueVernetzungen: "neue Vernetzungen", geliked: "Beiträge geliked", firmenGefolgt: "Unternehmensseiten gefolgt", inmails: "InMails",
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
  if (await killSwitch()) throw new StopRun("Not-Aus aktiv");
  if (acc?.paused) throw new StopRun("Konto wurde pausiert");
  if (!ctx.run.manual && ctx.deps.now() > ctx.windowEnd) throw new StopRun("Zeitfenster vorbei");
  if (wait) await ctx.deps.sleep(delaySeconds(ctx.deps.rng, ctx.account.limits) * 1000 * ctx.deps.delayFactor);
}

/** Fehler von LinkedIn: Bei Warnung, Einschränkung oder Verbindungsabbruch sofort pausieren. */
async function guarded<T>(ctx: Ctx, fn: () => Promise<T>): Promise<T> {
  try {
    try {
      return await fn();
    } catch (e) {
      // Unipile-API kurz überlastet: einmal warten und wiederholen, das Konto nicht pausieren
      if (!(e instanceof ProviderError && e.code === "busy")) throw e;
      await ctx.deps.sleep(Math.max(e.retryAfterSec ?? 0, 60) * 1000 * ctx.deps.delayFactor);
      try {
        return await fn();
      } catch (e2) {
        if (e2 instanceof ProviderError && e2.code === "busy") throw new StopRun("Unipile ist überlastet, Lauf endet ohne Pause");
        throw e2;
      }
    }
  } catch (e) {
    if (e instanceof ProviderError && e.pausesAccount) {
      await autoPause(ctx.account, e.message, ctx.deps.rng, ctx.deps.now());
      throw new StopRun(e.message);
    }
    throw e;
  }
}

/** Übersprungene Person fürs Protokoll und die Übersicht („Übersprungene Profile“ je Grund) */
async function skipped(ctx: Ctx, leadId: number, fn: string, reason: string) {
  ctx.summary.uebersprungen++;
  await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId, action: "Übersprungen", detail: `${fn} · ${reason}` });
}

async function note(ctx: Ctx, key: string, text: string) {
  if (ctx.notes.has(key)) return;
  ctx.notes.add(key);
  await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, level: "warnung", action: "Hinweis", detail: text });
}

/** Gesperrt aus hartem Grund (Absage, manuelle Sperre). Der Sammelgrund „bereits über CompLeadly kontaktiert“ zählt nicht. */
export async function isHardBlocked(accountId: number, p: Parameters<typeof isBlocked>[1]) {
  const conds = [];
  const nk = nameKey(`${p.firstName ?? ""} ${p.lastName ?? ""}`);
  if (nk) conds.push(eq(blocklist.profileUrl, nk));
  if (p.providerId) conds.push(eq(blocklist.providerId, p.providerId));
  if (p.publicId) conds.push(eq(blocklist.publicId, p.publicId));
  if (p.profileUrl) conds.push(eq(blocklist.profileUrl, p.profileUrl));
  if (!conds.length) return false;
  const rows = await db.select({ id: blocklist.id }).from(blocklist)
    .where(and(eq(blocklist.accountId, accountId), ne(blocklist.reason, "Bereits über CompLeadly kontaktiert"), or(...conds))).limit(1);
  return rows.length > 0;
}

export async function isBlocked(accountId: number, p: { providerId?: string | null; publicId?: string | null; profileUrl?: string | null; firstName?: string | null; lastName?: string | null }) {
  const conds = [];
  // Aus CompLeadly ohne Profil-Link übernommene Personen: Abgleich über den Namen
  const nk = nameKey(`${p.firstName ?? ""} ${p.lastName ?? ""}`);
  if (nk) conds.push(eq(blocklist.profileUrl, nk));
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
function hiddenName(p: { firstName: string; lastName: string }) {
  const full = `${p.firstName} ${p.lastName}`.trim().toLowerCase();
  return !full || full === "linkedin member" || full === "linkedin-mitglied" || full === "linkedin mitglied";
}

async function upsertLead(ctx: Ctx, p: Profile, source: "zielgruppe" | "profilbesucher"): Promise<{ lead: Lead; created: boolean }> {
  const existing = await findLeadByProfile(ctx.account.id, p);
  if (existing) return { lead: existing, created: false };
  const [lead] = await db.insert(leads).values({
    accountId: ctx.account.id, campaignId: ctx.campaign.id,
    firstName: p.firstName, lastName: p.lastName, gender: guessGender(p.firstName),
    headline: p.headline, company: p.company ?? null,
    profileUrl: p.profileUrl || profileUrlFor(p.publicId ?? p.providerId),
    providerId: p.providerId, publicId: p.publicId, hasPhoto: p.hasPhoto, source,
    audienceId: source === "zielgruppe" ? ctx.campaign.audienceId : null,
    status: p.isRelation ? "vernetzt" : p.invitationPending ? "eingeladen" : "neu",
    skipReason: p.isRelation ? "war schon vernetzt" : p.invitationPending ? "schon eingeladen" : null,
  }).onConflictDoNothing().returning();
  if (!lead) {
    const again = await findLeadByProfile(ctx.account.id, p);
    return { lead: again!, created: false };
  }
  return { lead, created: true };
}

/**
 * Wessen Leads eine Funktion bearbeitet (Quelle je Funktion). Standard: die Personen dieser Kampagne.
 * Zielgruppe / Profilbesucher / Vernetzte / Alle gelten für das ganze Konto, über Kampagnen hinweg.
 * Gesperrte, geantwortete und übersprungene Personen filtern die Schritte selbst heraus.
 */
function fromSource(ctx: Ctx, fn: string) {
  const src = parseSource(ctx.campaign.settings.sources?.[fn]);
  const acc = eq(leads.accountId, ctx.account.id);
  switch (src.kind) {
    case "zielgruppe": return and(acc, eq(leads.audienceId, src.audienceId))!;
    case "profilbesucher": return and(acc, eq(leads.source, "profilbesucher"))!;
    case "vernetzte": return and(acc, inArray(leads.status, ["vernetzt", "nachricht1", "nachricht2", "geantwortet"]))!;
    case "alle": return acc;
    default: return eq(leads.campaignId, ctx.campaign.id);
  }
}

/** Warum ein Schritt nichts tun konnte: steht im Protokoll, damit „Starten“ nie wortlos bleibt */
const EMPTY_HINT: Record<string, [string, string]> = {
  einladen: ["Vernetzen", "Eingeladen werden nur besuchte Personen, deren Besuch mindestens 2 Stunden her ist."],
  inmail: ["InMail", "InMails gehen nur an besuchte Personen mit offenem Profil."],
  nachricht1: ["Kampagnennachricht 1", "Nachricht 1 geht nur an neu Vernetzte (höchstens so alt wie eingestellt), die noch keine Nachricht haben."],
  nachricht2: ["Kampagnennachricht 2", "Nachricht 2 geht nur an Personen, die Nachricht 1 vor genug Tagen bekamen und nicht geantwortet haben."],
  liken: ["Beiträge liken", "Geliked wird nur bei Personen, mit denen du vernetzt bist und die das Tool schon kennt."],
  firmen: ["Unternehmensseiten folgen", "Gefolgt wird nur den Firmen besuchter Personen mit bekannter Firma."],
};
async function emptyStep(ctx: Ctx, fn: string) {
  const key = `leer-${fn}`;
  if (ctx.notes.has(key)) return;
  ctx.notes.add(key);
  const [label, hint] = EMPTY_HINT[fn] ?? [fn, ""];
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(leads).where(fromSource(ctx, fn));
  await log({
    accountId: ctx.account.id, campaignId: ctx.campaign.id, action: "Keine passenden Personen",
    detail: `${label}: nichts zu tun. Quelle „${sourceLabel(ctx.campaign.settings.sources?.[fn], [])}“ enthält ${n} bekannte Person${n === 1 ? "" : "en"}, keine davon passt gerade. ${hint}`,
  });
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
    if (!isApproved(ctx.deps.approval, v)) continue;
    if (done >= max || ctx.budget.invites <= 0) break;
    if (hiddenName(v)) continue;
    const { lead } = await upsertLead(ctx, v, "profilbesucher");
    if (!lead || lead.skipReason || !["neu", "besucht"].includes(lead.status)) continue;
    if (await isBlocked(ctx.account.id, lead)) {
      ctx.summary.uebersprungen++;
      continue;
    }
    if (ctx.campaign.settings.skipWithoutPhoto && !v.hasPhoto) {
      await db.update(leads).set({ skipReason: "kein Foto" }).where(eq(leads.id, lead.id));
      await skipped(ctx, lead.id, "Profilbesucher", "kein Foto");
      continue;
    }
    await checkpoint(ctx);
    if (await invite(ctx, lead)) {
      done++;
      ctx.summary.profilbesucherEingeladen++;
    }
  }
}

async function invite(ctx: Ctx, lead: Lead, noteTemplate?: string): Promise<boolean> {
  if (!lead.providerId) return false;
  const inviteNote = noteTemplate?.trim() ? renderMessage(noteTemplate, lead, ctx.account.senderName) : undefined;
  try {
    const { invitationId } = await guarded(ctx, () => ctx.deps.provider.invite(lead.providerId!, inviteNote));
    await db.update(leads).set({ status: "eingeladen", invitationId, invitedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "einladung", action: "Einladung gesendet", detail: `${lead.firstName} ${lead.lastName}${inviteNote ? " (mit Notiz)" : ""}` });
    ctx.budget.invites--;
    return true;
  } catch (e) {
    if (e instanceof ProviderError && e.code === "invite_limit") {
      // Nicht weiter gegen das Limit anlaufen: für den Rest des Laufs keine Einladungen mehr
      ctx.budget.invites = 0;
      await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, level: "warnung", action: "Einladungslimit erreicht", detail: `LinkedIn nimmt gerade keine Einladung an (${lead.firstName} ${lead.lastName}). Keine weiteren Einladungen in diesem Lauf.` });
      return false;
    }
    if (e instanceof ProviderError && (e.code === "already_done" || e.code === "not_found")) {
      await db.update(leads).set({ skipReason: e.code === "already_done" ? "schon eingeladen" : "Profil nicht gefunden" }).where(eq(leads.id, lead.id));
      return false;
    }
    throw e;
  }
}

function autoVisits(ctx: Ctx): number {
  const s = ctx.campaign.settings;
  const target = s.auto?.einladen ? ctx.budget.invites : s.invites.max;
  return autoVisitCount(ctx.budget.visits, target);
}

/* ---------- 2. Besuchen und folgen ---------- */
async function stepVisitAndFollow(ctx: Ctx) {
  const s = ctx.campaign.settings;
  const adv = s.advanced;
  const n = s.auto?.besuchen ? autoVisits(ctx) : pickCount(ctx.deps.rng, s.visitFollow.min, s.visitFollow.max, ctx.budget.visits);
  if (n <= 0) return;
  await fillFromSearch(ctx, n);
  const [{ open }] = await db.select({ open: sql<number>`count(*)::int` }).from(leads)
    .where(and(eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "neu"), isNull(leads.skipReason)));
  if (open === 0 && ctx.campaign.searchUrls.length === 0) {
    await note(ctx, "nosearch", `Kampagne ${ctx.campaign.name}: keine Suchlinks und keine importierten Leads`);
  }

  const candidates = await db.select().from(leads).where(and(
    eq(leads.campaignId, ctx.campaign.id), eq(leads.status, "neu"), isNull(leads.skipReason),
  )).orderBy(asc(leads.createdAt), asc(leads.id)).limit(n * 2);

  let done = 0;
  for (const lead of candidates) {
    if (!isApproved(ctx.deps.approval, lead)) continue;
    if (done >= n) break;
    if (await isBlocked(ctx.account.id, lead)) {
      await db.update(leads).set({ status: "gesperrt" }).where(eq(leads.id, lead.id));
      ctx.summary.uebersprungen++;
      continue;
    }
    // Überschrift aus der Suche passt nicht: gar nicht erst besuchen (spart Besuche)
    const pre = genderSkip(adv, lead.gender) ?? headlineSkip(adv, lead.headline);
    if (pre) {
      await db.update(leads).set({ skipReason: pre }).where(eq(leads.id, lead.id));
      await skipped(ctx, lead.id, "Besuchen", pre);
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
      : s.skipWithoutPhoto && !p.hasPhoto ? "kein Foto" : profileSkip(adv, p);
    await db.update(leads).set({
      status: p.isRelation ? "vernetzt" : p.invitationPending ? "eingeladen" : "besucht",
      visitedAt: at, hasPhoto: p.hasPhoto, openProfile: p.openProfile ?? lead.openProfile, providerId: p.providerId || lead.providerId, publicId: p.publicId ?? lead.publicId,
      headline: p.headline ?? lead.headline, skipReason,
      company: lead.company ?? p.company ?? null, companyProviderId: p.companyProviderId ?? lead.companyProviderId,
    }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "besuch", action: "Profil besucht", detail: `${lead.firstName} ${lead.lastName}${skipReason ? ` (${skipReason})` : ""}` });
    ctx.budget.visits--;
    ctx.summary.besucht++;
    done++;
    if (skipReason) {
      await skipped(ctx, lead.id, "Besuchen", skipReason);
      continue;
    }
    if (adv?.follow === false) continue;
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

/**
 * Holt neue Personen aus den Suchlinks der Kampagne, bis genug unbesuchte da sind
 * (höchstens 3 Seiten je Lauf). Ist ein Suchlink durch, geht es mit dem nächsten weiter.
 */
async function fillFromSearch(ctx: Ctx, needed: number) {
  const c = ctx.campaign;
  const urls = expandSearchUrls(c.searchUrls);
  if (urls.length === 0) return;
  const a = ctx.deps.approval;
  if (a) {
    // Nicht neu suchen (die Reihenfolge wechselt), sondern genau die Personen aus dem Probelauf übernehmen
    for (const p of a.profiles.filter((x) => x.source !== "profilbesucher")) {
      if (await isBlocked(ctx.account.id, p)) continue;
      await upsertLead(ctx, { ...p, companyProviderId: p.companyProviderId ?? null }, "zielgruppe");
    }
    if (a.search) {
      // jsonb liefert das Datum als Text zurück
      const st = { ...a.search, searchExhaustedAt: a.search.searchExhaustedAt ? new Date(a.search.searchExhaustedAt) : null };
      Object.assign(c, st);
      await db.update(campaigns).set(st).where(eq(campaigns.id, c.id));
    }
    return;
  }
  for (let page = 0; page < 3; page++) {
    const open = await db.select({ id: leads.id }).from(leads)
      .where(and(eq(leads.campaignId, c.id), eq(leads.status, "neu"), isNull(leads.skipReason))).limit(needed);
    if (open.length >= needed) return;
    if (c.searchExhaustedAt || c.searchIndex >= urls.length) {
      return audienceExhausted(ctx);
    }
    const url = urls[c.searchIndex];
    // Sales-Navigator-Links gehen nur mit Sales-Navigator-Abo: sonst überspringen und Bescheid geben
    if (isSalesNavUrl(url) && ctx.account.linkedinPlan !== "sales_navigator") {
      await note(ctx, `salesnav-${c.searchIndex}`, `Zielgruppe ${c.name}: Sales-Navigator-Link übersprungen, das Konto hat kein Sales Navigator`);
      c.searchIndex += 1;
      c.searchCursor = null;
      if (c.searchIndex >= urls.length) c.searchExhaustedAt = ctx.deps.now();
      await db.update(campaigns).set({ searchIndex: c.searchIndex, searchCursor: null, searchExhaustedAt: c.searchExhaustedAt }).where(eq(campaigns.id, c.id));
      continue;
    }
    await checkpoint(ctx);
    const res = await guarded(ctx, () => ctx.deps.provider.search(url, c.searchCursor));
    let hidden = 0, blocked = 0, fresh = 0, known = 0;
    for (const p of res.profiles) {
      // Außerhalb des Netzwerks zeigt LinkedIn nur „LinkedIn Member“: nicht ansprechbar, überspringen
      if (hiddenName(p)) { hidden++; continue; }
      if (await isBlocked(ctx.account.id, p)) { blocked++; continue; }
      const { created } = await upsertLead(ctx, p, "zielgruppe");
      if (created) fresh++; else known++;
    }
    // Nachvollziehbar machen, warum ein Lauf nichts findet (z. B. alles schon über CompLeadly kontaktiert)
    await log({
      accountId: ctx.account.id, campaignId: c.id, action: "Suche",
      detail: `Suchlink ${c.searchIndex + 1} von ${urls.length}${c.searchCursor ? `, Seite ab ${c.searchCursor}` : ""}: ${res.profiles.length} Treffer, ${fresh} neu, ${known} schon bekannt, ${blocked} auf der Sperrliste, ${hidden} ohne Namen`,
    });
    const done = !res.cursor || res.profiles.length === 0;
    if (done) {
      c.searchIndex += 1;
      c.searchCursor = null;
      if (c.searchIndex >= urls.length) c.searchExhaustedAt = ctx.deps.now();
    } else {
      c.searchCursor = res.cursor;
    }
    await db.update(campaigns).set({ searchIndex: c.searchIndex, searchCursor: c.searchCursor, searchExhaustedAt: c.searchExhaustedAt })
      .where(eq(campaigns.id, c.id));
  }
}

/* ---------- 3. Einladen ---------- */
async function stepInvite(ctx: Ctx) {
  const s = ctx.campaign.settings;
  const n = s.auto?.einladen ? ctx.budget.invites : pickCount(ctx.deps.rng, s.invites.min, s.invites.max, ctx.budget.invites);
  if (n <= 0) return;
  // Erst einladen, wenn der Besuch mindestens 2 Std. her ist (wirkt natürlicher)
  const visitedBefore = new Date(ctx.deps.now().getTime() - 2 * 3600_000);
  const candidates = await db.select().from(leads).where(and(
    fromSource(ctx, "einladen"), eq(leads.status, "besucht"), isNull(leads.skipReason), lte(leads.visitedAt, visitedBefore),
  )).orderBy(asc(leads.visitedAt)).limit(n * 2);
  if (candidates.length === 0) await emptyStep(ctx, "einladen");
  let done = 0;
  for (const lead of candidates) {
    if (!isApproved(ctx.deps.approval, lead)) continue;
    if (done >= n || ctx.budget.invites <= 0) break;
    if (await isBlocked(ctx.account.id, lead)) {
      await db.update(leads).set({ status: "gesperrt" }).where(eq(leads.id, lead.id));
      continue;
    }
    if (s.skipWithoutPhoto && !lead.hasPhoto) continue;
    // Offene Profile bekommen eine InMail statt einer Einladung
    if (s.advanced?.inviteSkipOpenProfiles && lead.openProfile) continue;
    await checkpoint(ctx);
    if (await invite(ctx, lead, s.advanced?.inviteNote)) {
      done++;
      ctx.summary.eingeladen++;
    }
  }
}

/* ---------- InMail an offene Profile (statt Einladung) ---------- */
async function stepInMail(ctx: Ctx) {
  const max = ctx.campaign.settings.inmail?.max ?? 0;
  const n = Math.min(max, ctx.budget.messages);
  if (n <= 0) return;
  if (!ctx.campaign.inmailText.trim()) return note(ctx, "inmailtext", "InMail hat keinen Text, Schritt übersprungen");
  if (ctx.account.linkedinPlan === "basic") return note(ctx, "inmailplan", "InMails brauchen LinkedIn Premium oder Sales Navigator, Schritt übersprungen");
  const visitedBefore = new Date(ctx.deps.now().getTime() - 2 * 3600_000);
  const candidates = await db.select().from(leads).where(and(
    fromSource(ctx, "inmail"), eq(leads.status, "besucht"), eq(leads.openProfile, true), isNull(leads.skipReason),
    isNull(leads.inmailAt), isNotNull(leads.providerId), lte(leads.visitedAt, visitedBefore),
  )).orderBy(asc(leads.visitedAt)).limit(n * 2);
  if (candidates.length === 0) await emptyStep(ctx, "inmail");
  let done = 0;
  for (const c of candidates) {
    if (!isApproved(ctx.deps.approval, c)) continue;
    if (done >= n || ctx.budget.messages <= 0) break;
    const lead = await stillEligible(ctx, c.id, "besucht");
    if (!lead) continue;
    if (ctx.campaign.settings.skipWithoutPhoto && !lead.hasPhoto) continue;
    await checkpoint(ctx);
    if (!(await stillEligible(ctx, lead.id, "besucht"))) continue;
    const body = renderMessage(ctx.campaign.inmailText, lead, ctx.account.senderName);
    const subject = renderMessage(ctx.campaign.inmailSubject, lead, ctx.account.senderName);
    const [reserved] = await db.insert(messages).values({ leadId: lead.id, direction: "raus", kind: "inmail", body, sentAt: ctx.deps.now() })
      .onConflictDoNothing().returning();
    if (!reserved) continue;
    let res;
    try {
      res = await guarded(ctx, () => ctx.deps.provider.sendInMail(lead.providerId!, subject, body));
    } catch (e) {
      await db.delete(messages).where(eq(messages.id, reserved.id));
      // Kein Premium oder keine InMail-Credits: Schritt für diesen Lauf beenden
      if (e instanceof ProviderError && (e.code === "not_supported" || e.code === "other")) {
        return note(ctx, "inmail", `InMail nicht möglich: ${e.message}`);
      }
      throw e;
    }
    const at = ctx.deps.now();
    await db.update(messages).set({ externalId: res.messageId || null, sentAt: at }).where(eq(messages.id, reserved.id));
    await db.update(leads).set({ status: "inmail", inmailAt: at, chatId: res.chatId || lead.chatId }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "nachricht", action: "InMail gesendet", detail: `${lead.firstName} ${lead.lastName}` });
    ctx.budget.messages--;
    ctx.summary.inmails++;
    done++;
  }
}

/* ---------- 4. Zurückziehen ---------- */
async function stepWithdraw(ctx: Ctx) {
  // Im freigegebenen Lauf wird nichts zurückgezogen (war nicht Teil der gezeigten Liste)
  if (ctx.deps.approval) return;
  const s = ctx.campaign.settings.withdraw;
  const perDay = ctx.account.limits.withdrawPerDay ?? DEFAULT_WITHDRAW_PER_DAY;
  const left = Math.min(ctx.campaign.settings.auto?.zurueckziehen ? perDay : s.max, perDay - await countKindSince(ctx.account.id, "rueckzug", startOfBerlinDay(ctx.deps.now())));
  if (left <= 0) return;
  const cutoff = new Date(ctx.deps.now().getTime() - s.olderThanDays * 86400_000);
  const invitations = await guarded(ctx, () => ctx.deps.provider.sentInvitations());
  let done = 0;
  for (const inv of invitations) {
    if (done >= left) break;
    const lead = await findLeadByProfile(ctx.account.id, { providerId: inv.providerId, publicId: inv.publicId });
    const sentAt = inv.sentAt ?? lead?.invitedAt;
    if (!sentAt || sentAt > cutoff) continue;
    // Nur selbst verschickte: die Person muss im Tool als eingeladen stehen (nicht aus CompLeadly oder von Hand)
    if (ctx.campaign.settings.advanced?.withdrawOnlyOwn && (!lead?.invitedAt || lead.source === "compleadly_import")) continue;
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

/** Schlüsselwort-Filter der Kampagnennachrichten: Person dauerhaft für Nachrichten auslassen */
async function skipMessage(ctx: Ctx, lead: Lead) {
  const why = messageSkip(ctx.campaign.settings.advanced, lead);
  if (!why) return false;
  await db.update(leads).set({ skipReason: why }).where(eq(leads.id, lead.id));
  await skipped(ctx, lead.id, "Kampagnennachricht", why);
  return true;
}

/** Zielgruppe zu Ende: melden, auf Wunsch Kampagne abschalten und Mail schicken */
async function audienceExhausted(ctx: Ctx) {
  const c = ctx.campaign;
  if (c.settings.advanced?.onExhausted !== "abschalten" || ctx.deps.approval) {
    return note(ctx, "exhausted", `Zielgruppe ${c.name} ist ausgeschöpft. Bitte neue Suchlinks eintragen oder Leads importieren.`);
  }
  if (ctx.notes.has("exhausted")) return;
  ctx.notes.add("exhausted");
  // Nur abschalten, nicht den laufenden Lauf abbrechen: Einladungen und Nachrichten an bereits Besuchte gehen heute noch
  await db.update(campaigns).set({ active: false }).where(eq(campaigns.id, c.id));
  await log({ accountId: ctx.account.id, campaignId: c.id, level: "warnung", action: "Kampagne abgeschaltet", detail: `Zielgruppe ${c.name} ist ausgeschöpft` });
  const [user] = await db.select({ email: schema.users.email }).from(schema.users).where(eq(schema.users.id, ctx.account.userId));
  if (user) {
    await sendMail(user.email, `Kampagne abgeschaltet: ${c.name}`,
      `Die Zielgruppe der Kampagne „${c.name}“ ist ausgeschöpft. Die Kampagne wurde abgeschaltet, wie in den Einstellungen gewünscht.\n\nNeue Suchlinks unter Zielgruppen eintragen und die Kampagne wieder einschalten.`);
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

/** Importierte Personen (z. B. aus CompLeadly) haben noch keine interne LinkedIn-ID: einmal nachschlagen */
async function ensureProviderId(ctx: Ctx, lead: Lead): Promise<Lead | null> {
  if (lead.providerId) return lead;
  if (!lead.publicId) return null;
  try {
    const p = await guarded(ctx, () => ctx.deps.provider.visit(lead.publicId!));
    const [updated] = await db.update(leads).set({ providerId: p.providerId }).where(eq(leads.id, lead.id)).returning();
    return updated;
  } catch (e) {
    if (e instanceof ProviderError && !e.pausesAccount) {
      await db.update(leads).set({ skipReason: "Profil nicht gefunden" }).where(eq(leads.id, lead.id));
      return null;
    }
    throw e;
  }
}

/* ---------- 5. Nachricht 1 ---------- */
async function stepMessage1(ctx: Ctx) {
  const s = ctx.campaign.settings.message1;
  const n = ctx.campaign.settings.auto?.nachricht1 ? ctx.budget.messages : Math.min(s.max, ctx.budget.messages);
  if (n <= 0) return;
  if (!ctx.campaign.message1.trim()) return note(ctx, "m1text", "Nachricht 1 hat keinen Text, Schritt übersprungen");
  const since = new Date(ctx.deps.now().getTime() - s.maxConnectionAgeDays * 86400_000);
  const candidates = await db.select().from(leads).where(and(
    fromSource(ctx, "nachricht1"), eq(leads.status, "vernetzt"), isNull(leads.skipReason),
    isNull(leads.message1At), gte(leads.connectedAt, since),
  )).orderBy(asc(leads.connectedAt)).limit(n * 2);
  if (candidates.length === 0) await emptyStep(ctx, "nachricht1");
  let done = 0;
  for (const c of candidates) {
    if (!isApproved(ctx.deps.approval, c)) continue;
    if (done >= n || ctx.budget.messages <= 0) break;
    const fresh = await stillEligible(ctx, c.id, "vernetzt");
    const lead = fresh ? await ensureProviderId(ctx, fresh) : null;
    if (!lead?.providerId) continue;
    if (await skipMessage(ctx, lead)) continue;
    // Nur wenn noch kein Nachrichtenverlauf besteht
    if (await guarded(ctx, () => ctx.deps.provider.hasConversation(lead.providerId!))) {
      await db.update(leads).set({ skipReason: "Verlauf vorhanden" }).where(eq(leads.id, lead.id));
      await skipped(ctx, lead.id, "Nachricht 1", "bereits Nachrichtenverlauf");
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
  const n = ctx.campaign.settings.auto?.nachricht2 ? ctx.budget.messages : Math.min(s.max, ctx.budget.messages);
  if (n <= 0) return;
  if (!ctx.campaign.message2.trim()) return note(ctx, "m2text", "Nachricht 2 hat keinen Text, Schritt übersprungen");
  const before = new Date(ctx.deps.now().getTime() - s.minDaysAfterMessage1 * 86400_000);
  const candidates = await db.select().from(leads).where(and(
    fromSource(ctx, "nachricht2"), eq(leads.status, "nachricht1"), isNull(leads.skipReason),
    isNull(leads.repliedAt), isNull(leads.message2At), lte(leads.message1At, before),
  )).orderBy(asc(leads.message1At)).limit(n * 2);
  if (candidates.length === 0) await emptyStep(ctx, "nachricht2");
  let done = 0;
  for (const c of candidates) {
    if (!isApproved(ctx.deps.approval, c)) continue;
    if (done >= n || ctx.budget.messages <= 0) break;
    const fresh = await stillEligible(ctx, c.id, "nachricht1");
    const lead = fresh ? await ensureProviderId(ctx, fresh) : null;
    if (!lead?.providerId || !lead.message1At) continue;
    if (await skipMessage(ctx, lead)) continue;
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

/* ---------- Version 2: Beiträge liken ---------- */
async function stepLikePosts(ctx: Ctx) {
  const s = ctx.campaign.settings;
  const max = s.auto?.liken ? todaysLimits(ctx.account.limits, ctx.account.rampStartedAt, ctx.deps.now()).visits : s.likePosts?.max ?? 0;
  if (max <= 0) return;
  const n = Math.max(0, max - (await countKindSince(ctx.account.id, "like", startOfBerlinDay(ctx.deps.now()))));
  const candidates = await db.select().from(leads).where(and(
    fromSource(ctx, "liken"), inArray(leads.status, ["vernetzt", "nachricht1", "nachricht2"]),
    isNull(leads.likedAt), isNull(leads.repliedAt), or(isNotNull(leads.providerId), isNotNull(leads.publicId)),
    // Aus CompLeadly übernommene Vernetzte dürfen geliked werden, sonst nur Personen ohne Überspringgrund
    or(isNull(leads.skipReason), eq(leads.skipReason, IMPORT_SKIP_REASON)),
  )).orderBy(desc(leads.connectedAt)).limit(n * 2);
  if (candidates.length === 0) await emptyStep(ctx, "liken");
  let done = 0;
  for (const c of candidates) {
    if (!isApproved(ctx.deps.approval, c)) continue;
    if (done >= n) break;
    // Liken ist kein Anschreiben: die Sperre „bereits über CompLeadly kontaktiert“ gilt hier nicht, Absagen und manuelle Sperren schon
    if (await isHardBlocked(ctx.account.id, c)) continue;
    await checkpoint(ctx);
    // Importierte Kontakte kennen die LinkedIn-ID noch nicht: einmal nachladen
    const lead = await ensureProviderId(ctx, c);
    if (!lead?.providerId) continue;
    let liked: boolean;
    try {
      liked = await guarded(ctx, () => ctx.deps.provider.likeLatestPost(lead.providerId!));
    } catch (e) {
      if (e instanceof ProviderError && e.code === "not_supported") return note(ctx, "like", "Liken ist über die Schnittstelle nicht verfügbar");
      if (e instanceof ProviderError && e.code === "not_found") liked = false;
      else throw e;
    }
    // likedAt auch ohne Beitrag setzen, damit die Person nicht jeden Lauf erneut geprüft wird
    await db.update(leads).set({ likedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
    if (!liked) continue;
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "like", action: "Beitrag geliked", detail: `${lead.firstName} ${lead.lastName}` });
    done++;
    ctx.summary.geliked++;
  }
}

/* ---------- Version 2: Unternehmensseiten folgen ---------- */
async function stepFollowCompany(ctx: Ctx) {
  const s = ctx.campaign.settings;
  const max = s.auto?.firmen ? Math.min(todaysLimits(ctx.account.limits, ctx.account.rampStartedAt, ctx.deps.now()).visits, 15) : s.followCompany?.max ?? 0;
  if (max <= 0) return;
  const n = Math.max(0, max - (await countKindSince(ctx.account.id, "firma", startOfBerlinDay(ctx.deps.now()))));
  const candidates = await db.select().from(leads).where(and(
    fromSource(ctx, "firmen"), isNotNull(leads.companyProviderId), isNull(leads.companyFollowedAt), isNull(leads.skipReason),
    inArray(leads.status, ["besucht", "eingeladen", "vernetzt", "nachricht1", "nachricht2"]),
  )).orderBy(asc(leads.visitedAt)).limit(n * 3);
  if (candidates.length === 0) await emptyStep(ctx, "firmen");
  let done = 0;
  for (const lead of candidates) {
    if (!isApproved(ctx.deps.approval, lead) || (ctx.deps.approval && !ctx.deps.approval.companies.includes(lead.companyProviderId!))) continue;
    if (done >= n) break;
    // Jede Firma nur einmal je Konto
    const [already] = await db.select({ id: leads.id }).from(leads).where(and(
      eq(leads.accountId, ctx.account.id), eq(leads.companyProviderId, lead.companyProviderId!), isNotNull(leads.companyFollowedAt),
    )).limit(1);
    if (already) {
      await db.update(leads).set({ companyFollowedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
      continue;
    }
    await checkpoint(ctx);
    try {
      await guarded(ctx, () => ctx.deps.provider.followCompany(lead.companyProviderId!));
    } catch (e) {
      if (e instanceof ProviderError && e.code === "not_supported") return note(ctx, "company", "Unternehmensseiten folgen ist über die Schnittstelle nicht verfügbar");
      if (e instanceof ProviderError && (e.code === "not_found" || e.code === "already_done")) {
        await db.update(leads).set({ companyFollowedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
        continue;
      }
      throw e;
    }
    await db.update(leads).set({ companyFollowedAt: ctx.deps.now() }).where(eq(leads.id, lead.id));
    await log({ accountId: ctx.account.id, campaignId: ctx.campaign.id, leadId: lead.id, kind: "firma", action: "Unternehmensseite gefolgt", detail: lead.company ?? lead.companyProviderId ?? "" });
    done++;
    ctx.summary.firmenGefolgt++;
  }
}

/** Plant einen Testlauf sofort (Button in der Oberfläche) */
export async function planManualRun(accountId: number, campaignId: number, now = new Date(), onlyStep?: StepKey) {
  const [r] = await db.insert(runs).values({ accountId, campaignId, day: berlinDay(now), plannedAt: now, manual: true, onlyStep: onlyStep ?? null }).returning();
  return r;
}

