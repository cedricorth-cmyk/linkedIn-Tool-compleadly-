"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { destroySession, requireAdmin, requireUser } from "@/lib/auth";
import { addLog, ownAccount, ownCampaign, ownLead } from "@/lib/access";
import { unknownPlaceholders } from "@/lib/salutation";
import { peopleFromCsv } from "@/lib/csv";
import { DEFAULT_ACCOUNT_LIMITS, DEFAULT_CAMPAIGN_SETTINGS, NEW_CAMPAIGN_TEXTS } from "@/lib/defaults";
import { addToBlocklist, handleAccountStatus, handleIncomingMessage } from "@/engine/events";
import { normalizeProfileUrl, publicIdFromUrl } from "@/engine/profile";
import { planManualRun } from "@/engine/run";
import { unipileConfigured } from "@/engine/unipile";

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

const campaignSchema = z.object({
  name: z.string().trim().min(1, "Name fehlt"),
  searchUrl: z.string().trim().url("Such-URL ist keine gültige Adresse").or(z.literal("")),
  weekdays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Mindestens ein Wochentag"),
  visitorInvitesMax: int(0, 50),
  visitFollowMin: int(0, 100), visitFollowMax: int(0, 100),
  invitesMin: int(0, 100), invitesMax: int(0, 100),
  withdrawMax: int(0, 100), withdrawOlderThanDays: int(1, 90),
  message1Max: int(0, 50), message1MaxAge: int(1, 90),
  message2Max: int(0, 50), message2MinDays: int(1, 90),
  skipWithoutPhoto: z.boolean(),
  windowStart: time, windowEnd: time,
  message1: z.string().trim().min(1, "Nachricht 1 fehlt"),
  message2: z.string().trim().min(1, "Nachricht 2 fehlt"),
});

export async function saveCampaign(campaignId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  const parsed = campaignSchema.safeParse({
    ...Object.fromEntries(formData),
    weekdays: formData.getAll("weekdays"),
    skipWithoutPhoto: formData.get("skipWithoutPhoto") === "on",
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const v = parsed.data;
  if (v.visitFollowMin > v.visitFollowMax || v.invitesMin > v.invitesMax) {
    return { error: "„Von“ darf nicht größer sein als „bis“." };
  }
  if (v.windowStart >= v.windowEnd) return { error: "Das Zeitfenster muss vor dem Ende beginnen." };
  const unknown = [...unknownPlaceholders(v.message1), ...unknownPlaceholders(v.message2)];
  if (unknown.length) return { error: `Unbekannter Platzhalter: ${unknown.join(", ")}` };

  const searchChanged = (v.searchUrl || null) !== campaign.searchUrl;
  await db.update(campaigns).set({
    name: v.name,
    searchUrl: v.searchUrl || null,
    // Neue Suche: wieder von vorne beginnen
    ...(searchChanged ? { searchCursor: null, searchExhaustedAt: null } : {}),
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
    },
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
    message1: source?.message1 ?? NEW_CAMPAIGN_TEXTS.message1,
    message2: source?.message2 ?? NEW_CAMPAIGN_TEXTS.message2,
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

/* ---------- Konto-Einstellungen ---------- */

const accountSchema = z.object({
  name: z.string().trim().min(1, "Kontoname fehlt"),
  senderName: z.string().trim().max(80),
  invitesPerDay: int(0, 100),
  visitsPerDay: int(0, 200),
  messagesPerDay: int(0, 100),
  rampPerWeek: int(0, 20),
  delayMinSec: int(10, 1800),
  delayMaxSec: int(10, 3600),
});

export async function saveAccount(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const parsed = accountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, senderName, ...limits } = parsed.data;
  if (limits.delayMinSec > limits.delayMaxSec) return { error: "Pause: „von“ darf nicht größer sein als „bis“." };
  await db.update(linkedinAccounts).set({ name, senderName, limits }).where(eq(linkedinAccounts.id, accountId));
  await addLog({
    accountId, action: "Einstellungen geändert",
    detail: `Einladungen ${limits.invitesPerDay}, Besuche ${limits.visitsPerDay}, Nachrichten ${limits.messagesPerDay} pro Tag, Pause ${limits.delayMinSec}–${limits.delayMaxSec} s`,
  });
  revalidatePath("/", "layout");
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
  if (!(file instanceof File) || file.size === 0) return { error: "Bitte eine CSV-Datei wählen." };
  if (file.size > 20 * 1024 * 1024) return { error: "Datei ist größer als 20 MB." };
  const { people, skipped } = peopleFromCsv(await file.text());
  if (!people.length) return { error: "Keine LinkedIn-Profiladressen in der Datei gefunden." };
  let added = 0;
  for (let i = 0; i < people.length; i += 500) {
    const chunk = people.slice(i, i + 500).map((p) => ({
      accountId, profileUrl: normalizeProfileUrl(p.profileUrl), publicId: publicIdFromUrl(p.profileUrl),
      name: `${p.firstName} ${p.lastName}`.trim() || null, reason: "Bereits über CompLeadly kontaktiert",
    }));
    const rows = await db.insert(blocklist).values(chunk).onConflictDoNothing().returning({ id: blocklist.id });
    added += rows.length;
  }
  await addLog({ accountId, action: "CompLeadly-Import", detail: `${added} neu auf der Sperrliste, ${people.length - added} schon vorhanden, ${skipped} Zeilen ohne Profil` });
  revalidatePath("/sperrliste");
  return { ok: `${added} Personen gesperrt (${people.length - added} waren schon drauf, ${skipped} Zeilen ohne Profiladresse).` };
}

export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const current = String(formData.get("current") ?? "");
  const next = String(formData.get("next") ?? "");
  if (next.length < 10) return { error: "Das neue Passwort braucht mindestens 10 Zeichen." };
  const [row] = await db.select().from(users).where(eq(users.id, user.id));
  if (!(await bcrypt.compare(current, row.passwordHash))) return { error: "Aktuelles Passwort stimmt nicht." };
  await db.update(users).set({ passwordHash: await bcrypt.hash(next, 12) }).where(eq(users.id, user.id));
  return { ok: "Passwort geändert." };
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
  await db.update(users).set({ passwordHash: await bcrypt.hash(pw, 12) }).where(eq(users.id, userId));
  return { ok: "Passwort gesetzt." };
}

export async function unipileReady() {
  return unipileConfigured();
}
