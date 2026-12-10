"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { destroySession, requireUser } from "@/lib/auth";
import { addLog, ownAccount, ownCampaign, ownLead } from "@/lib/access";
import { unknownPlaceholders } from "@/lib/salutation";

const { linkedinAccounts, campaigns, leads, messages, blocklist } = schema;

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

  await db.update(campaigns).set({
    name: v.name,
    searchUrl: v.searchUrl || null,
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

export async function toggleCampaign(campaignId: number) {
  const user = await requireUser();
  const campaign = await ownCampaign(user.id, campaignId);
  await db.update(campaigns).set({ active: !campaign.active }).where(eq(campaigns.id, campaignId));
  await addLog({
    accountId: campaign.accountId, campaignId,
    action: campaign.active ? "Kampagne gestoppt" : "Kampagne aktiviert", detail: campaign.name,
  });
  revalidatePath("/", "layout");
}

/* ---------- Konto-Einstellungen ---------- */

const limitsSchema = z.object({
  name: z.string().trim().min(1),
  invitesPerDay: int(0, 100),
  visitsPerDay: int(0, 200),
  messagesPerDay: int(0, 100),
  rampPerWeek: int(0, 20),
});

export async function saveAccount(accountId: number, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  await ownAccount(user.id, accountId);
  const parsed = limitsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, ...limits } = parsed.data;
  await db.update(linkedinAccounts).set({ name, limits }).where(eq(linkedinAccounts.id, accountId));
  await addLog({
    accountId, action: "Limits geändert",
    detail: `Einladungen ${limits.invitesPerDay}, Besuche ${limits.visitsPerDay}, Nachrichten ${limits.messagesPerDay} pro Tag`,
  });
  revalidatePath("/", "layout");
  return { ok: "Gespeichert." };
}

/* ---------- Leads und Antworten ---------- */

export async function setGender(leadId: number, formData: FormData) {
  const user = await requireUser();
  await ownLead(user.id, leadId);
  const g = formData.get("gender");
  await db.update(leads).set({ gender: g === "m" || g === "w" ? g : null }).where(eq(leads.id, leadId));
  revalidatePath(`/leads/${leadId}`);
}

/** Nur für Tests in Etappe 1: tut so, als hätte die Person geantwortet. */
export async function simulateReply(leadId: number, formData: FormData) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  const body = String(formData.get("body") ?? "").trim() || "Ja, gerne.";
  const now = new Date();
  await db.insert(messages).values({ leadId, direction: "rein", kind: "antwort", body, sentAt: now });
  if (lead.status !== "gesperrt") {
    await db.update(leads).set({ status: "geantwortet", repliedAt: now }).where(eq(leads.id, leadId));
  }
  await addLog({
    accountId: lead.accountId, campaignId: lead.campaignId, leadId,
    action: "Antwort erhalten", detail: `${lead.firstName} ${lead.lastName}: Ablauf für diese Person gestoppt (simuliert)`,
  });
  revalidatePath("/", "layout");
}

/** Antwort erledigt und an HubSpot übergeben (in Etappe 1 nur simuliert). */
export async function handleReply(leadId: number) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  const now = new Date();
  await db.update(leads).set({ replyHandledAt: now, handedToHubspotAt: lead.handedToHubspotAt ?? now })
    .where(eq(leads.id, leadId));
  await addLog({
    accountId: lead.accountId, campaignId: lead.campaignId, leadId,
    action: "An HubSpot übergeben", detail: `${lead.firstName} ${lead.lastName} (simuliert, noch kein echter Versand)`,
  });
  revalidatePath("/", "layout");
}

/** Absage oder Widerspruch: dauerhaft sperren. */
export async function blockLead(leadId: number, formData: FormData) {
  const user = await requireUser();
  const lead = await ownLead(user.id, leadId);
  const reason = String(formData.get("reason") ?? "").trim() || "Absage";
  await db.insert(blocklist)
    .values({ accountId: lead.accountId, profileUrl: lead.profileUrl, name: `${lead.firstName} ${lead.lastName}`, reason })
    .onConflictDoNothing();
  await db.update(leads).set({ status: "gesperrt", replyHandledAt: new Date() }).where(eq(leads.id, leadId));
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
  const url = v.profileUrl.replace(/\/+$/, "");
  await db.insert(blocklist).values({ accountId, profileUrl: url, name: v.name || null, reason: v.reason }).onConflictDoNothing();
  await db.update(leads).set({ status: "gesperrt" })
    .where(and(eq(leads.accountId, accountId), eq(leads.profileUrl, url)));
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
