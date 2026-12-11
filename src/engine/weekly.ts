/**
 * Wochenbericht (wie die Statistik-Mail von CompLeadly): einmal pro Woche je Nutzer,
 * Standard montags 14:30 Uhr. Ohne SMTP steht er im Protokoll und in der Oberfläche.
 */
import { and, count, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { getSetting, setSetting } from "./settings";
import { sendMail } from "./notify";
import { log } from "./log";
import { berlinDay, berlinMonday, berlinParts } from "./time";

const { linkedinAccounts, logEntries, leads, runs, users } = schema;

export type WeeklyPrefs = { on: boolean; weekday: number; time: string; lastSentWeek?: string };
export const WEEKLY_DEFAULT: WeeklyPrefs = { on: true, weekday: 1, time: "14:30" };
const key = (userId: number) => `wochenbericht:${userId}`;

export async function weeklyPrefs(userId: number): Promise<WeeklyPrefs> {
  return { ...WEEKLY_DEFAULT, ...(await getSetting<WeeklyPrefs>(key(userId))) };
}
export async function saveWeeklyPrefs(userId: number, p: Omit<WeeklyPrefs, "lastSentWeek">) {
  const cur = await weeklyPrefs(userId);
  await setSetting(key(userId), { ...cur, ...p });
}

/** Zeilen des Berichts: Name im Protokoll -> Bezeichnung im Bericht */
export const REPORT_ROWS: [string, string][] = [
  ["Profil besucht", "Profile besucht"],
  ["Gefolgt", "Gefolgt"],
  ["Einladung gesendet", "Einladungen"],
  ["Einladung zurückgezogen", "Zurückgezogen"],
  ["Nachricht 1 gesendet", "Nachricht 1"],
  ["Nachricht 2 gesendet", "Nachricht 2"],
  ["InMail gesendet", "InMails"],
  ["Beitrag geliked", "Likes"],
  ["Unternehmensseite gefolgt", "Firmen gefolgt"],
  ["Antwort erhalten", "Antworten"],
];

export type AccountReport = {
  id: number; name: string; paused: boolean; pausedUntil: Date | null;
  counts: Record<string, { now: number; before: number }>;
  connected: { now: number; before: number };
  runs: { fertig: number; abgebrochen: number; uebersprungen: number };
  problems: { level: string; action: string; detail: string | null; at: Date }[];
  openInvites: number;
  clean: boolean;
};

export type WeeklyReport = { from: Date; to: Date; accounts: AccountReport[]; clean: boolean; subject: string; text: string };

const WEEK = 7 * 86400_000;

export async function buildWeeklyReport(userId: number, now: Date): Promise<WeeklyReport> {
  const from = new Date(now.getTime() - WEEK), before = new Date(now.getTime() - 2 * WEEK);
  const accts = await db.select().from(linkedinAccounts).where(eq(linkedinAccounts.userId, userId)).orderBy(linkedinAccounts.id);
  const ids = accts.map((a) => a.id);
  const accounts: AccountReport[] = [];
  if (ids.length) {
    const actions = REPORT_ROWS.map(([a]) => a);
    const [acts, conn, runRows, probs, open] = await Promise.all([
      db.select({ accountId: logEntries.accountId, action: logEntries.action, recent: sql<boolean>`${logEntries.createdAt} >= ${from.toISOString()}::timestamptz`, n: count() })
        .from(logEntries).where(and(inArray(logEntries.accountId, ids), inArray(logEntries.action, actions), gte(logEntries.createdAt, before), lt(logEntries.createdAt, now)))
        .groupBy(logEntries.accountId, logEntries.action, sql`3`),
      db.select({ accountId: leads.accountId, recent: sql<boolean>`${leads.connectedAt} >= ${from.toISOString()}::timestamptz`, n: count() })
        .from(leads).where(and(inArray(leads.accountId, ids), gte(leads.connectedAt, before), lt(leads.connectedAt, now), sql`${leads.invitedAt} is not null`))
        .groupBy(leads.accountId, sql`2`),
      db.select({ accountId: runs.accountId, status: runs.status, n: count() }).from(runs)
        .where(and(inArray(runs.accountId, ids), eq(runs.manual, false), gte(runs.plannedAt, from), lt(runs.plannedAt, now))).groupBy(runs.accountId, runs.status),
      db.select().from(logEntries).where(and(inArray(logEntries.accountId, ids), inArray(logEntries.level, ["warnung", "fehler"]), gte(logEntries.createdAt, from), lt(logEntries.createdAt, now)))
        .orderBy(sql`${logEntries.createdAt} desc`).limit(50),
      db.select({ accountId: leads.accountId, n: count() }).from(leads).where(and(inArray(leads.accountId, ids), eq(leads.status, "eingeladen"))).groupBy(leads.accountId),
    ]);
    for (const a of accts) {
      const counts = Object.fromEntries(REPORT_ROWS.map(([act]) => {
        const rows = acts.filter((r) => r.accountId === a.id && r.action === act);
        return [act, { now: rows.find((r) => r.recent)?.n ?? 0, before: rows.find((r) => !r.recent)?.n ?? 0 }];
      }));
      const c = conn.filter((r) => r.accountId === a.id);
      const r = (s: string) => runRows.find((x) => x.accountId === a.id && x.status === s)?.n ?? 0;
      const problems = probs.filter((p) => p.accountId === a.id).slice(0, 5)
        .map((p) => ({ level: p.level, action: p.action, detail: p.detail, at: p.createdAt }));
      const hasError = probs.some((p) => p.accountId === a.id && p.level === "fehler");
      const report: AccountReport = {
        id: a.id, name: a.name, paused: a.paused, pausedUntil: a.pausedUntil, counts,
        connected: { now: c.find((x) => x.recent)?.n ?? 0, before: c.find((x) => !x.recent)?.n ?? 0 },
        runs: { fertig: r("fertig"), abgebrochen: r("abgebrochen"), uebersprungen: r("uebersprungen") },
        problems, openInvites: open.find((o) => o.accountId === a.id)?.n ?? 0,
        clean: !a.paused && !hasError && r("abgebrochen") === 0,
      };
      accounts.push(report);
    }
  }
  const clean = accounts.every((a) => a.clean);
  const fmt = (d: Date) => d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
  const subject = `Wochenbericht LinkedIn-Outreach ${fmt(from)}–${fmt(now)}: ${clean ? "alles sauber durchgelaufen" : "bitte ansehen"}`;
  const diff = (n: number, b: number) => (n === b ? "" : ` (${n > b ? "+" : ""}${n - b} zur Vorwoche)`);
  const lines: string[] = [subject, ""];
  if (!accounts.length) lines.push("Kein LinkedIn-Konto angelegt.");
  for (const a of accounts) {
    lines.push(`${a.name}: ${a.clean ? "alles sauber" : "bitte ansehen"}${a.paused ? `, pausiert${a.pausedUntil ? ` bis ${fmt(a.pausedUntil)}` : ""}` : ""}`);
    lines.push(`  Läufe: ${a.runs.fertig} fertig, ${a.runs.abgebrochen} abgebrochen, ${a.runs.uebersprungen} übersprungen`);
    for (const [act, label] of REPORT_ROWS) {
      const v = a.counts[act];
      if (v.now || v.before) lines.push(`  ${label}: ${v.now}${diff(v.now, v.before)}`);
    }
    lines.push(`  Neu vernetzt: ${a.connected.now}${diff(a.connected.now, a.connected.before)}`);
    const inv = a.counts["Einladung gesendet"].now;
    if (inv) lines.push(`  Annahmequote (grob): ${Math.round((a.connected.now / inv) * 100)} %`);
    lines.push(`  Offene Einladungen: ${a.openInvites}`);
    if (a.problems.length) {
      lines.push("  Warnungen und Fehler:");
      for (const p of a.problems) lines.push(`  - ${p.at.toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })} ${p.action}${p.detail ? `: ${p.detail}` : ""}`);
    }
    lines.push("");
  }
  lines.push("Details: https://linkedin.orthxbizai.com (Übersicht und Protokoll)");
  return { from, to: now, accounts, clean, subject, text: lines.join("\n") };
}

/** Im Zeitplaner einmal pro Minute: fälligen Wochenbericht je Nutzer verschicken */
export async function sendDueWeeklyReports(now: Date) {
  const p = berlinParts(now);
  const hhmm = `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
  const week = berlinMonday(now);
  const all = await db.select({ id: users.id, email: users.email }).from(users);
  for (const u of all) {
    const prefs = await weeklyPrefs(u.id);
    if (!prefs.on || prefs.weekday !== p.weekday || hhmm < prefs.time || prefs.lastSentWeek === week) continue;
    const r = await buildWeeklyReport(u.id, now);
    if (!r.accounts.length) continue;
    // Zuerst als verschickt markieren: lieber einmal fehlen als doppelt
    await setSetting(`wochenbericht:${u.id}`, { ...prefs, lastSentWeek: week });
    let via = "nur-app";
    try { via = await sendMail(u.email, r.subject, r.text); } catch (e) { via = `Mail fehlgeschlagen: ${(e as Error).message}`; }
    await log({
      accountId: r.accounts[0].id, level: r.clean ? "info" : "warnung", action: "Wochenbericht",
      detail: `${r.clean ? "Alles sauber" : "Bitte ansehen"} (${berlinDay(r.from)} bis ${berlinDay(now)}, ${via === "email" ? "per Mail" : via === "nur-app" ? "nur in der App, Mail nicht eingerichtet" : via})`,
    });
  }
}
