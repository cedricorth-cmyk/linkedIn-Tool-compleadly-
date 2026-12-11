/**
 * Frühwarnungen, bevor LinkedIn richtig einschränkt:
 * - zu viele offene Einladungen (CompLeadly-Sicherheitsregel: höchstens 200)
 * - stark fallende Annahmequote (Zeichen, dass das Konto „unsichtbar“ geschaltet wurde)
 */
import { and, count, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { LinkedinAccount } from "@/db/schema";
import { log } from "./log";
import { sendMail } from "./notify";
import { recoveryLimits } from "./events";

const { leads, logEntries, linkedinAccounts, users } = schema;
const DAY = 86400_000;

export const OPEN_INVITES_MAX = 200;

/** Offene Einladungen dieses Kontos laut eigener Daten */
export async function openInvites(accountId: number): Promise<number> {
  const [r] = await db.select({ n: count() }).from(leads)
    .where(and(eq(leads.accountId, accountId), eq(leads.status, "eingeladen")));
  return r?.n ?? 0;
}

/** Wurde dieser Eintrag seit `since` schon geschrieben? (damit Warnungen nicht jeden Lauf kommen) */
export async function loggedSince(accountId: number, action: string, since: Date): Promise<boolean> {
  const [r] = await db.select({ n: count() }).from(logEntries)
    .where(and(eq(logEntries.accountId, accountId), eq(logEntries.action, action), gte(logEntries.createdAt, since)));
  return (r?.n ?? 0) > 0;
}

async function acceptance(accountId: number, from: Date, to: Date) {
  const [r] = await db.select({
    sent: count(),
    accepted: sql<number>`count(${leads.connectedAt})::int`,
  }).from(leads).where(and(eq(leads.accountId, accountId), isNotNull(leads.invitedAt), gte(leads.invitedAt, from), lt(leads.invitedAt, to)));
  const sent = r?.sent ?? 0;
  const accepted = r?.accepted ?? 0;
  return { sent, accepted, rate: sent ? accepted / sent : 0 };
}

export type AcceptanceCheck = { recent: { sent: number; rate: number }; before: { sent: number; rate: number }; dropped: boolean };

/**
 * Annahmequote der Einladungen von vor 4 bis 17 Tagen gegen die von vor 18 bis 45 Tagen.
 * Gilt als eingebrochen, wenn sie auf weniger als die Hälfte fällt (je mindestens 20 Einladungen)
 * oder bei mindestens 30 Einladungen unter 10 % liegt.
 */
export async function checkAcceptance(accountId: number, now: Date): Promise<AcceptanceCheck> {
  const recent = await acceptance(accountId, new Date(now.getTime() - 17 * DAY), new Date(now.getTime() - 4 * DAY));
  const before = await acceptance(accountId, new Date(now.getTime() - 45 * DAY), new Date(now.getTime() - 18 * DAY));
  const halved = recent.sent >= 20 && before.sent >= 20 && before.rate > 0 && recent.rate < before.rate / 2;
  const low = recent.sent >= 30 && recent.rate < 0.1;
  return { recent, before, dropped: halved || low };
}

const pct = (r: number) => `${Math.round(r * 100)} %`;

/**
 * Höchstens einmal in 7 Tagen: bei eingebrochener Annahmequote Startwerte halbieren,
 * Steigerung neu beginnen und den Kontoinhaber informieren. Keine Pause.
 */
export async function acceptanceWatch(account: LinkedinAccount, now: Date): Promise<boolean> {
  const action = "Annahmequote eingebrochen";
  if (await loggedSince(account.id, action, new Date(now.getTime() - 7 * DAY))) return false;
  const c = await checkAcceptance(account.id, now);
  if (!c.dropped) return false;
  const limits = recoveryLimits(account.limits);
  await db.update(linkedinAccounts).set({ limits, rampStartedAt: now }).where(eq(linkedinAccounts.id, account.id));
  const detail = `Letzte 2 Wochen ${pct(c.recent.rate)} von ${c.recent.sent}, davor ${pct(c.before.rate)} von ${c.before.sent}. Startwerte halbiert, Einladungen ${account.limits.invitesPerDay} → ${limits.invitesPerDay}`;
  await log({ accountId: account.id, level: "warnung", action, detail });
  const [user] = await db.select().from(users).where(eq(users.id, account.userId));
  if (user) {
    await sendMail(user.email, `LinkedIn: deutlich weniger Annahmen bei ${account.name}`,
      `Hallo ${user.name},\n\nbeim Konto "${account.name}" werden deutlich weniger Einladungen angenommen.\n${detail}.\n\nDas kann heißen, dass LinkedIn das Konto weniger anzeigt („unsichtbar“). Das Tool läuft mit halbierten Mengen weiter.\nBitte prüfe auch Zielgruppe und Profil. Werte ändern geht in der App unter Einstellungen.\n`,
    ).catch(async (e) => log({ accountId: account.id, level: "fehler", action: "Meldung nicht zugestellt", detail: (e as Error).message }));
  }
  return true;
}
