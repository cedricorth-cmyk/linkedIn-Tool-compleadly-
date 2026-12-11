"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { createSession, destroySession, requireAdmin, requireUser } from "@/lib/auth";
import { addLog, ownAccount, ownCampaign, ownLead } from "@/lib/access";
import { unknownPlaceholders } from "@/lib/salutation";
import { peopleFromCsv } from "@/lib/csv";
import { parseCompleadlyFile } from "@/lib/compleadly";
import { importCompleadlyRecords } from "@/engine/compleadly-import";
import { DEFAULT_ACCOUNT_LIMITS, DEFAULT_CAMPAIGN_SETTINGS, PLAN_LABEL } from "@/lib/defaults";
import { addToBlocklist, handleAccountStatus, handleIncomingMessage } from "@/engine/events";
import { normalizeProfileUrl, publicIdFromUrl } from "@/engine/profile";
import { isBlocked, planManualRun } from "@/engine/run";
import { guessGender } from "@/engine/gender";
import { dryRun } from "@/engine/dryrun";
import { PROBE_MAX_AGE_MIN } from "@/engine/approved";
import { setSetting } from "@/engine/settings";
import { createMcpToken, revokeMcpToken } from "@/mcp/tokens";

const { users, linkedinAccounts, campaigns, leads, blocklist, runs } = schema;

export type FormState = { ok?: string; error?: string } | undefined;

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit als HH:MM");

export async function logout() {
  await destroySession();
  redirect("/login");
}

export async function switchAccount(formData: FormData) {
  const user = await requireUser();
  const id = Number(formData.get("accountId"));
  await ownAccount(user.id, id);
  (await cookies()).set("account", String(id), { httpOnly: true, sameSite: "lax", path: "/" });
  revalidatePath("/", "layout");
}

/* ---------- Pause ---------- */

export async function pauseAccount(accountId: number, formData: FormData) {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const hours = Number(formData.get("hours") ?? 0);
  const until = hours > 0 ? new Date(Date.now() + hours * 3600_000) : null;
  await db.update(linkedinAccounts)
    .set({ paused: true, pausedUntil: until, pauseReason: "Manuell pausiert" })
    .where(eq(linkedinAccounts.id, accountId));
  await addLog({
    accountId, level: "warnung", action: "Pausiert",
    detail: until ? `Manuell für ${hours} Std.` : "Manuell, bis zur Fortsetzung",
  });
  revalidatePath("/", "layout");
}

export async function resumeAccount(accountId: number) {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  await db.update(linkedinAccounts)
    .set({ paused: false, pausedUntil: null, pauseReason: null })
    .where(eq(linkedinAccounts.id, accountId));
  await addLog({ accountId, action: "Fortgesetzt", detail: "Manuell fortgesetzt" });
  revalidatePath("/", "layout");
}

/* ---------- Kampagnen ---------- */

/** Aktivieren nur mit eigenen Texten für die eingeschalteten Nachrichten-Schritte */
function campaignTextsMissing(c: { message1: string; message2: string; settings: { message1: { max: number }; message2: { max: number }; inmail?: { max: number } }; inmailText: string }): string | null {
  if (c.settings.message1.max > 0 && !c.message1.trim()) return "Nachricht 1";
  if (c.settings.message2.max > 0 && !c.message2.trim()) return "Nachricht 2";
  if ((c.settings.inmail?.max ?? 0) > 0 && !c.inmailText.trim()) return "die InMail";
  return null;
}

const campaignSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt"),
  searchUrls: z.array(z.string().url("Ein Suchlink ist keine gültige Adresse").refine((u) => /linkedin\.com\/search\/results\/people/i.test(u), "Suchlinks müssen aus der LinkedIn-Personensuche stammen (linkedin.com/search/results/people/…)")).max(20),
  weekdays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Mindestens ein Wochentag"),
  visitorInvitesMax: int(0, 50),
  visitFollowMin: int(0, 100), visitFollowMax: int(0, 100),
  invitesMin: int(0, 100), invitesMax: int(0, 100),
  withdrawMax: int(0, 100), withdrawOlderThanDays: int(1, 90),
  message1Max: int(0, 50), message1MaxAge: int(1, 90),
  message2Max: int(0, 50), message2MinDays: int(1, 90),
  likePostsMax: int(0, 50), followCompanyMax: int(0, 50), inmailMax: int(0, 50),
  inmailSubject: z.string().trim().max(200).default(""),
  inmailText: z.string().trim().max(8000).default(""),
  skipWithoutPhoto: z.boolean(),
  windowStart: time, windowEnd: time,
  message1: z.string().trim().max(8000),
  message2: z.string().trim().max(8000),
});

export async function saveCampaign(campaignId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  const parsed = campaignSchema.safeParse({
    ...Object.fromEntries(formData),
    searchUrls: String(formData.get("searchUrls") ?? "").split(/\s+/).map((x) => x.trim()).filter(Boolean),
    weekdays: formData.getAll("weekdays"),
    skipWithoutPhoto: formData.get("skipWithoutPhoto") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  if (v.visitFollowMin > v.visitFollowMax || v.invitesMin > v.invitesMax) {
    return { error: "„Von“ darf nicht größer sein als „bis“." };
  }
  if (v.windowStart >= v.windowEnd) return { error: "Das Zeitfenster muss vor dem Ende beginnen." };
  const unknown = [...unknownPlaceholders(v.message1), ...unknownPlaceholders(v.message2), ...unknownPlaceholders(v.inmailText), ...unknownPlaceholders(v.inmailSubject)];
  if (unknown.length) return { error: `Unbekannter Platzhalter: ${unknown.join(", ")}` };

  const urls = [...new Set(v.searchUrls)];
  const searchChanged = urls.join("\n") !== campaign.searchUrls.join("\n");
  await db.update(campaigns).set({
    name: v.name,
    searchUrls: urls,
    // Geänderte Suchlinks: wieder beim ersten beginnen
    ...(searchChanged ? { searchIndex: 0, searchCursor: null, searchExhaustedAt: null } : {}),
    weekdays: [...new Set(v.weekdays)].sort(),
    message1: v.message1,
    message2: v.message2,
    settings: {
      visitorInvites: { max: v.visitorInvitesMax },
      visitFollow: { min: v.visitFollowMin, max: v.visitFollowMax },
      invites: { min: v.invitesMin, max: v.invitesMax },
      withdraw: { max: v.withdrawMax, olderThanDays: v.withdrawOlderThanDays },
      message1: { max: v.message1Max, maxConnectionAgeDays: v.message1MaxAge },
      message2: { max: v.message2Max, minDaysAfterMessage1: v.message2MinDays },
      skipWithoutPhoto: v.skipWithoutPhoto,
      window: { start: v.windowStart, end: v.windowEnd },
      likePosts: { max: v.likePostsMax },
      followCompany: { max: v.followCompanyMax },
      inmail: { max: v.inmailMax },
    },
    inmailSubject: v.inmailSubject,
    inmailText: v.inmailText,
  }).where(eq(campaigns.id, campaignId));
  await addLog({ accountId: campaign.accountId, campaignId, action: "Kampagne geändert", detail: v.name });
  revalidatePath("/kampagnen", "layout");
  return { ok: "Gespeichert." };
}

export async function createCampaign(accountId: number, formData: FormData) {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const name = String(formData.get("name") ?? "").trim() || "Neue Kampagne";
  const copyFrom = Number(formData.get("copyFrom")) || null;
  const source = copyFrom ? await ownCampaign(user.id, copyFrom) : null;
  if (source && source.accountId !== accountId) throw new Error("Kein Zugriff");
  const [c] = await db.insert(campaigns).values({
    accountId, name,
    weekdays: source?.weekdays ?? [1, 3, 5],
    active: false,
    settings: source?.settings ?? DEFAULT_CAMPAIGN_SETTINGS,
    // Keine vorgebauten Texte: jede Kampagne bekommt ihre eigenen (auch beim Kopieren nur die Einstellungen)
    message1: "",
    message2: "",
  }).returning();
  await addLog({ accountId, campaignId: c.id, action: "Kampagne angelegt", detail: name });
  redirect(`/kampagnen/${c.id}`);
}

export async function deleteCampaign(campaignId: number) {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  // Leads bleiben erhalten (ohne Kampagne), damit niemand doppelt angeschrieben wird
  await db.delete(campaigns).where(eq(campaigns.id, campaignId));
  await addLog({ accountId: campaign.accountId, action: "Kampagne gelöscht", detail: campaign.name });
  redirect("/kampagnen");
}

export async function toggleCampaign(campaignId: number) {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  if (!campaign.active) {
    const missing = campaignTextsMissing(campaign);
    if (missing) redirect(`/kampagnen/${campaignId}?fehlt=${encodeURIComponent(missing)}`);
  }
  await db.update(campaigns).set({ active: !campaign.active }).where(eq(campaigns.id, campaignId));
  if (campaign.active) {
    await db.update(runs).set({ status: "uebersprungen", error: "Kampagne gestoppt" })
      .where(and(eq(runs.campaignId, campaignId), eq(runs.status, "geplant")));
  }
  await addLog({
    accountId: campaign.accountId, campaignId,
    action: campaign.active ? "Kampagne gestoppt" : "Kampagne aktiviert", detail: campaign.name,
  });
  revalidatePath("/", "layout");
}

/** Lauf sofort starten (der Hintergrund-Prozess greift ihn innerhalb einer Minute auf) */
export async function startRunNow(campaignId: number) {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  const account = await ownAccount(user.id, campaign.accountId);
  if (account.paused) return;
  const open = await db.select({ id: runs.id }).from(runs)
    .where(and(eq(runs.accountId, account.id), inArray(runs.status, ["laeuft"])));
  if (open.length) return;
  await planManualRun(account.id, campaign.id);
  await addLog({ accountId: account.id, campaignId, action: "Lauf von Hand gestartet", detail: campaign.name });
  redirect("/laeufe");
}

/** Leads per CSV in eine Kampagne laden (z. B. Export aus der LinkedIn-Suche oder einem anderen Tool) */
export async function importLeads(campaignId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine CSV-Datei wählen." };
  if (file.size > 20 * 1024 * 1024) return { error: "Datei ist größer als 20 MB." };
  const { people, skipped } = peopleFromCsv(await file.text());
  if (!people.length) return { error: "Keine LinkedIn-Profiladressen in der Datei gefunden." };
  let added = 0;
  let blocked = 0;
  let known = 0;
  for (const p of people) {
    const publicId = publicIdFromUrl(p.profileUrl);
    const profileUrl = normalizeProfileUrl(p.profileUrl);
    if (await isBlocked(campaign.accountId, { publicId, profileUrl })) {
      blocked++;
      continue;
    }
    const rows = await db.insert(leads).values({
      accountId: campaign.accountId, campaignId, profileUrl, publicId,
      firstName: p.firstName || "?", lastName: p.lastName, gender: guessGender(p.firstName),
      company: p.company || null, headline: p.headline || null, source: "import", status: "neu",
    }).onConflictDoNothing().returning({ id: leads.id });
    if (rows.length) added++;
    else known++;
  }
  await addLog({ accountId: campaign.accountId, campaignId, action: "Leads importiert", detail: `${added} neu, ${known} schon bekannt, ${blocked} gesperrt, ${skipped} ohne Profil` });
  if (campaign.searchExhaustedAt && added) await db.update(campaigns).set({ searchExhaustedAt: null }).where(eq(campaigns.id, campaignId));
  revalidatePath("/", "layout");
  return { ok: `${added} neue Leads. ${known} waren schon bekannt, ${blocked} stehen auf der Sperrliste, ${skipped} Zeilen ohne Profiladresse.` };
}

/** Probelauf: zeigt, was ein Lauf jetzt tun würde. Sendet nichts, ändert nichts. */
export async function dryRunCampaign(campaignId: number) {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  const account = await ownAccount(user.id, campaign.accountId);
  const run = await dryRun(account, campaignId);
  redirect(`/laeufe/${run.id}`);
}

/** Probelauf "genau so" ausführen: echter Lauf, der nur die im Probelauf gezeigten Personen bearbeitet */
export async function runApprovedProbe(probeId: number) {
  const user = await requireUser();
  const [probe] = await db.select().from(runs).where(and(eq(runs.id, probeId), eq(runs.status, "probelauf")));
  if (!probe?.approval) return;
  const account = await ownAccount(user.id, probe.accountId);
  if (account.paused || !probe.approval.profiles.length) return;
  // Nur frische Probeläufe: danach kann sich zu viel geändert haben
  if (Date.now() - probe.plannedAt.getTime() > PROBE_MAX_AGE_MIN * 60_000) redirect(`/laeufe/${probe.id}`);
  const open = await db.select({ id: runs.id }).from(runs)
    .where(and(eq(runs.accountId, account.id), inArray(runs.status, ["laeuft", "geplant"]), eq(runs.manual, true)));
  if (open.length) redirect("/laeufe");
  const r = await planManualRun(account.id, probe.campaignId);
  await db.update(runs).set({ approval: probe.approval }).where(eq(runs.id, r.id));
  await addLog({ accountId: account.id, campaignId: probe.campaignId, action: "Lauf von Hand gestartet", detail: `Genau wie Probelauf #${probe.id} (${probe.approval.profiles.length} Personen)` });
  redirect("/laeufe");
}

/* ---------- Konto-Einstellungen ---------- */

const accountSchema = z.object({
  name: z.string().trim().min(1, "Kontoname fehlt"),
  senderName: z.string().trim().max(80),
  profile: z.enum(["test", "neu", "eingespielt", "eigen"]).default("eigen"),
  invitesPerDay: int(0, 100),
  invitesMax: int(0, 100),
  invitesPerWeek: int(0, 200),
  visitsPerDay: int(0, 200),
  visitsMax: int(0, 200),
  messagesPerDay: int(0, 100),
  messagesMax: int(0, 150),
  rampPerWeek: int(0, 20),
  withdrawPerDay: int(0, 50),
  delayMinSec: int(10, 1800),
  delayMaxSec: int(10, 3600),
});

export async function saveAccount(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const before = await ownAccount(user.id, accountId);
  const parsed = accountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, senderName, ...limits } = parsed.data;
  if (limits.delayMinSec > limits.delayMaxSec) return { error: "Pause: „von“ darf nicht größer sein als „bis“." };
  if (limits.invitesMax < limits.invitesPerDay || limits.visitsMax < limits.visitsPerDay || limits.messagesMax < limits.messagesPerDay) {
    return { error: "Der Höchstwert darf nicht kleiner sein als der Startwert." };
  }
  // Neue Voreinstellung = Steigerung beginnt wieder bei Woche 1
  const restartRamp = limits.profile !== "eigen" && limits.profile !== before.limits.profile;
  await db.update(linkedinAccounts).set({ name, senderName, limits, ...(restartRamp ? { rampStartedAt: new Date() } : {}) })
    .where(eq(linkedinAccounts.id, accountId));
  await addLog({
    accountId, action: "Einstellungen geändert",
    detail: `Profil ${limits.profile}: Einladungen ${limits.invitesPerDay}–${limits.invitesMax} pro Tag / ${limits.invitesPerWeek} pro 7 Tage, Besuche ${limits.visitsPerDay}, Nachrichten ${limits.messagesPerDay} pro Tag, Pause ${limits.delayMinSec}–${limits.delayMaxSec} s`,
  });
  revalidatePath("/", "layout");
  return { ok: "Gespeichert." };
}

/** LinkedIn-Abo von Hand angeben oder korrigieren */
export async function setLinkedinPlan(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const plan = z.enum(["basic", "premium", "sales_navigator", "recruiter"]).safeParse(formData.get("plan"));
  if (!plan.success) return { error: "Bitte ein Abo wählen." };
  await db.update(linkedinAccounts).set({ linkedinPlan: plan.data, linkedinPlanSource: "angegeben" }).where(eq(linkedinAccounts.id, accountId));
  await addLog({ accountId, action: "LinkedIn-Abo angegeben", detail: PLAN_LABEL[plan.data] });
  revalidatePath("/einstellungen");
  return { ok: "Gespeichert." };
}

/** Echten Versand freigeben: nur mit verbundenem Konto und ausdrücklicher Bestätigung */
export async function setLive(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const account = await ownAccount(user.id, accountId);
  const enable = formData.get("enable") === "1";
  if (enable) {
    if (!account.unipileAccountId || account.status === "test") return { error: "Erst LinkedIn verbinden." };
    if (String(formData.get("confirm") ?? "").trim() !== "FREIGEBEN") return { error: "Bitte zur Bestätigung FREIGEBEN eintippen." };
    if (formData.get("compleadlyOff") !== "on") return { error: "Bitte bestätigen, dass CompLeadly für dieses Konto aus ist." };
  }
  await db.update(linkedinAccounts).set({ liveEnabled: enable, ...(enable ? { rampStartedAt: new Date() } : {}) })
    .where(eq(linkedinAccounts.id, accountId));
  await addLog({ accountId, level: "warnung", action: enable ? "Echter Versand freigegeben" : "Echter Versand gestoppt", detail: `durch ${user.name}` });
  revalidatePath("/", "layout");
  return { ok: enable ? "Freigegeben." : "Gestoppt." };
}

/** Nur im Testbetrieb: Warnung von LinkedIn simulieren, um die Auto-Pause zu prüfen */
export async function simulateWarning(accountId: number) {
  const user = await requireUser();
  const account = await ownAccount(user.id, accountId);
  if (account.status !== "test") return;
  await handleAccountStatus(account, "RESTRICTED", Math.random);
  revalidatePath("/", "layout");
}

/** Bereits in CompLeadly kontaktierte Personen: dauerhaft nicht mehr anschreiben */
export async function importCompleadly(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine Datei wählen (CSV oder JSON)." };
  if (file.size > 30 * 1024 * 1024) return { error: "Datei ist größer als 30 MB." };
  let parsed;
  try {
    parsed = parseCompleadlyFile(await file.text());
  } catch {
    return { error: "Datei konnte nicht gelesen werden. Erwartet wird ein CSV- oder JSON-Export." };
  }
  const { records, skipped } = parsed;
  if (!records.length) return { error: "Keine LinkedIn-Profiladressen in der Datei gefunden." };
  const rawCampaign = Number(formData.get("campaignId") ?? 0);
  let campaignId: number | null = null;
  if (rawCampaign > 0) {
    const c = await ownCampaign(user.id, rawCampaign);
    if (c.accountId !== accountId) return { error: "Kampagne gehört zu einem anderen Konto." };
    campaignId = c.id;
  }
  const continueSequences = formData.get("continue") === "on";
  const r = await importCompleadlyRecords(accountId, records, { campaignId, continueSequences });
  await addLog({
    accountId, action: "CompLeadly-Import",
    detail: `${r.imported} übernommen (${r.continued} laufen weiter), ${r.blocked} neu gesperrt, ${r.known} schon bekannt, ${r.messages} Nachrichten, ${skipped} Zeilen ohne Profil`,
  });
  revalidatePath("/", "layout");
  return {
    ok: `${r.imported} Personen übernommen, davon ${r.continued} laufen im neuen Tool weiter. ${r.blocked} neu auf der Sperrliste, ${r.known} waren schon bekannt, ${r.messages} Nachrichten im Verlauf${skipped ? `, ${skipped} Zeilen ohne Profiladresse` : ""}.`,
  };
}

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  if (next.length < 10) return { error: "Das neue Passwort braucht mindestens 10 Zeichen." };
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!(await bcrypt.compare(current, row.passwordHash))) return { error: "Aktuelles Passwort stimmt nicht." };
  await db.update(users).set({ passwordHash: await bcrypt.hash(next, 12), sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, user.id));
  // Andere Geräte abmelden, dieses Gerät angemeldet lassen
  await createSession(user.id);
  return { ok: "Passwort geändert. Andere Geräte wurden abgemeldet." };
}

/* ---------- Leads und Antworten ---------- */

export async function setGender(leadId: number, formData: FormData) {
  const user = await requireUser();
  await ownLead(user.id, leadId);
  const g = formData.get("gender");
  await db.update(leads).set({ gender: g === "m" || g === "w" ? g : null }).where(eq(leads.id, leadId));
  revalidatePath(`/leads/${leadId}`);
}

/** Nur im Testbetrieb: tut so, als hätte die Person geantwortet (gleicher Ablauf wie ein echter Webhook) */
export async function simulateReply(leadId: number, formData: FormData) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  const account = await ownAccount(user.id, lead.accountId);
  if (account.liveEnabled) return;
  const body = String(formData.get("body") ?? "").trim() || "Ja, gerne.";
  if (!lead.providerId) await db.update(leads).set({ providerId: `TEST-${lead.id}` }).where(eq(leads.id, lead.id));
  await handleIncomingMessage(account, {
    externalId: `MANUAL-${lead.id}-${Date.now()}`, chatId: lead.chatId, senderProviderId: lead.providerId ?? `TEST-${lead.id}`,
    selfProviderId: null, text: body, at: new Date(),
  });
  revalidatePath("/", "layout");
}

/** Antwort gelesen und erledigt */
export async function handleReply(leadId: number) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  await db.update(leads).set({ replyHandledAt: new Date() }).where(eq(leads.id, leadId));
  await addLog({ accountId: lead.accountId, campaignId: lead.campaignId, leadId, action: "Antwort erledigt", detail: `${lead.firstName} ${lead.lastName}` });
  revalidatePath("/", "layout");
}

/** Absage oder Widerspruch: dauerhaft sperren. */
export async function blockLead(leadId: number, formData: FormData) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  const reason = String(formData.get("reason") ?? "").trim() || "Absage";
  await addToBlocklist(lead.accountId, lead, reason);
  await db.update(leads).set({ replyHandledAt: new Date() }).where(eq(leads.id, leadId));
  await addLog({
    accountId: lead.accountId, campaignId: lead.campaignId, leadId, level: "warnung",
    action: "Gesperrt", detail: `${lead.firstName} ${lead.lastName}: ${reason}`,
  });
  revalidatePath("/", "layout");
}

/**
 * DSGVO-Löschung: entfernt alle Daten zur Person (Lead, Verlauf, Namen im Protokoll).
 * Übrig bleibt nur ein Sperrlisten-Eintrag ohne Namen, damit sie nie wieder angeschrieben wird.
 */
export async function deleteLeadData(leadId: number) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  await db.transaction(async (tx) => {
    await tx.insert(blocklist).values({
      accountId: lead.accountId, profileUrl: lead.profileUrl, publicId: lead.publicId, providerId: lead.providerId,
      name: null, reason: "Daten auf Wunsch gelöscht (DSGVO)",
    }).onConflictDoUpdate({ target: [blocklist.accountId, blocklist.profileUrl], set: { name: null, reason: "Daten auf Wunsch gelöscht (DSGVO)" } });
    await tx.update(schema.logEntries).set({ detail: "(Personendaten gelöscht)", leadId: null }).where(eq(schema.logEntries.leadId, leadId));
    await tx.delete(leads).where(eq(leads.id, leadId));
  });
  await addLog({ accountId: lead.accountId, action: "Personendaten gelöscht", detail: "auf Wunsch (DSGVO), Sperrlisten-Eintrag bleibt" });
  revalidatePath("/", "layout");
  redirect("/leads");
}

/* ---------- Sperrliste ---------- */

const blockSchema = z.object({
  profileUrl: z.string().trim().url("Bitte die LinkedIn-Profiladresse eintragen"),
  name: z.string().trim().optional(),
  reason: z.string().trim().min(1, "Grund fehlt"),
});

export async function addBlock(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const parsed = blockSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const url = normalizeProfileUrl(v.profileUrl);
  const publicId = publicIdFromUrl(v.profileUrl);
  await db.insert(blocklist).values({ accountId, profileUrl: url, publicId, name: v.name || null, reason: v.reason }).onConflictDoNothing();
  await db.update(leads).set({ status: "gesperrt" })
    .where(and(eq(leads.accountId, accountId), publicId ? eq(leads.publicId, publicId) : eq(leads.profileUrl, url)));
  await addLog({ accountId, level: "warnung", action: "Gesperrt", detail: `${v.name || url}: ${v.reason}` });
  revalidatePath("/sperrliste");
  return { ok: "Eingetragen." };
}

export async function removeBlock(id: number) {
  const user = await requireUser();
  const [row] = await db.select().from(blocklist).where(eq(blocklist.id, id));
  if (!row) return;
  await ownAccount(user.id, row.accountId);
  await db.delete(blocklist).where(eq(blocklist.id, id));
  await addLog({ accountId: row.accountId, action: "Von Sperrliste entfernt", detail: row.name ?? row.profileUrl });
  revalidatePath("/sperrliste");
}

/* ---------- Verwaltung (nur Admin) ---------- */

/** Not-Aus: stoppt sofort alle Konten aller Nutzer (laufende Läufe brechen bei der nächsten Aktion ab) */
export async function setKillSwitch(active: boolean) {
  const admin = await requireAdmin();
  await setSetting("notaus", { active, by: admin.name, at: new Date().toISOString() });
  if (active) {
    await db.update(runs).set({ status: "uebersprungen", error: "Not-Aus" }).where(eq(runs.status, "geplant"));
  }
  const accounts = await db.select({ id: linkedinAccounts.id }).from(linkedinAccounts);
  for (const a of accounts) {
    await addLog({ accountId: a.id, level: "warnung", action: active ? "Not-Aus" : "Not-Aus aufgehoben", detail: `durch ${admin.name}` });
  }
  revalidatePath("/", "layout");
}

const newUserSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt"),
  email: z.string().trim().toLowerCase().email("E-Mail ungültig"),
  password: z.string().min(10, "Passwort: mindestens 10 Zeichen"),
  accountName: z.string().trim().min(1, "Name des LinkedIn-Kontos fehlt"),
  senderName: z.string().trim().max(80),
});

export async function createUser(_prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = newUserSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, v.email));
  if (exists) return { error: "Diese E-Mail gibt es schon." };
  const [u] = await db.insert(users).values({ name: v.name, email: v.email, passwordHash: await bcrypt.hash(v.password, 12) }).returning();
  const [acc] = await db.insert(linkedinAccounts).values({ userId: u.id, name: v.accountName, senderName: v.senderName, limits: DEFAULT_ACCOUNT_LIMITS }).returning();
  await addLog({ accountId: acc.id, action: "Konto angelegt", detail: `von ${admin.name}` });
  revalidatePath("/verwaltung");
  return { ok: `${v.name} angelegt. Kampagnen legt der Nutzer selbst an.` };
}

export async function addAccountToUser(userId: number, formData: FormData) {
  const admin = await requireAdmin();
  const name = String(formData.get("accountName") ?? "").trim();
  if (!name) return;
  const [acc] = await db.insert(linkedinAccounts).values({
    userId, name, senderName: String(formData.get("senderName") ?? "").trim(), limits: DEFAULT_ACCOUNT_LIMITS,
  }).returning();
  await addLog({ accountId: acc.id, action: "Konto angelegt", detail: `von ${admin.name}` });
  revalidatePath("/verwaltung");
}

export async function resetPassword(userId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const pw = String(formData.get("password") ?? "");
  if (pw.length < 10) return { error: "Mindestens 10 Zeichen." };
  await db.update(users).set({ passwordHash: await bcrypt.hash(pw, 12), sessionVersion: sql`${users.sessionVersion} + 1` }).where(eq(users.id, userId));
  return { ok: "Passwort gesetzt, alte Anmeldungen sind ungültig." };
}

export async function saveLegal(kind: "impressum" | "datenschutz", _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const text = String(formData.get("text") ?? "").trim();
  if (!text) return { error: "Text fehlt." };
  await setSetting(kind, text);
  revalidatePath(`/${kind}`);
  return { ok: "Gespeichert." };
}

/* ---------- Claude-Zugang (MCP) ---------- */

export type TokenState = { ok?: string; error?: string; token?: string } | undefined;

const tokenSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt").max(60),
  scope: z.enum(["lesen", "bremsen"]),
  days: z.coerce.number().int().refine((d) => [30, 90, 365].includes(d), "Gültigkeit wählen"),
});

export async function createClaudeToken(_prev: TokenState, formData: FormData): Promise<TokenState> {
  const user = await requireUser();
  const parsed = tokenSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { token } = await createMcpToken(user.id, parsed.data);
  revalidatePath("/einstellungen");
  return { ok: "Schlüssel angelegt. Er wird nur jetzt angezeigt.", token };
}

export async function revokeClaudeToken(tokenId: number) {
  const user = await requireUser();
  await revokeMcpToken(user.id, tokenId);
  revalidatePath("/einstellungen");
}
