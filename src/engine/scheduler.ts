/**
 * Zeitplaner: läuft jede Minute im Worker.
 * - beendet abgelaufene Pausen
 * - plant für jedes Konto die Läufe des Tages (zufällige Startzeit im Zeitfenster)
 * - startet fällige Läufe
 * - gleicht ein paar Mal am Tag angenommene Einladungen ab
 * - holt im Testbetrieb simulierte Antworten ab
 */
import { and, eq, lt, lte } from "drizzle-orm";
import { sendDueWeeklyReports } from "./weekly";
import { db, schema } from "@/db";
import type { LinkedinAccount } from "@/db/schema";
import { handleIncomingMessage, handleNewRelation, syncRelations } from "./events";
import { log } from "./log";
import { providerFor } from "./providers";
import { hashString, randInt, seededRng, type Rng } from "./rng";
import { executeRun, type RunDeps } from "./run";
import { ApprovedOnlyProvider } from "./approved";
import { berlinDay, berlinParts, berlinTime, berlinWeekday } from "./time";
import { killSwitch, setSetting } from "./settings";

const { linkedinAccounts, campaigns, runs } = schema;

export type TickDeps = {
  now: () => Date;
  rng: Rng;
  sleep: (ms: number) => Promise<void>;
  /** Pausen-Faktor für den Simulator (echte Konten immer 1) */
  simDelayFactor: number;
  /** Läufe im Hintergrund starten (Worker) oder abwarten (Tests) */
  background: boolean;
};

const running = new Map<number, Promise<unknown>>();

/** Plant den Lauf eines Tages zu einer zufälligen, aber festen Zeit im Zeitfenster */
export function plannedStart(accountId: number, campaignId: number, day: string, window: { start: string; end: string }): Date {
  const start = berlinTime(day, window.start).getTime();
  const end = berlinTime(day, window.end).getTime();
  // Spätestens 2 Std. vor Fensterende starten, damit der Lauf Zeit hat
  const latest = Math.max(start, end - 2 * 3600_000);
  const rng = seededRng(hashString(`${accountId}:${campaignId}:${day}`));
  return new Date(start + Math.floor(rng() * (latest - start + 1)));
}

export async function planDay(account: LinkedinAccount, now: Date) {
  const day = berlinDay(now);
  const wd = berlinWeekday(now);
  const list = await db.select().from(campaigns).where(and(eq(campaigns.accountId, account.id), eq(campaigns.active, true)));
  for (const c of list) {
    if (!c.weekdays.includes(wd)) continue;
    const end = berlinTime(day, c.settings.window.end);
    if (now >= end) continue;
    await db.insert(runs).values({
      accountId: account.id, campaignId: c.id, day, plannedAt: plannedStart(account.id, c.id, day, c.settings.window),
    }).onConflictDoNothing();
  }
}

export async function tick(deps: TickDeps) {
  const now = deps.now();
  await setSetting("worker_heartbeat", now.toISOString());
  // Wochenbericht (auch bei Not-Aus, dann steht es im Bericht)
  try {
    await sendDueWeeklyReports(now);
  } catch (e) {
    console.error("Wochenbericht fehlgeschlagen:", e);
  }
  // Not-Aus: nichts planen, nichts starten
  if (await killSwitch()) return;

  // Abgelaufene Pausen beenden
  const resumed = await db.update(linkedinAccounts).set({ paused: false, pausedUntil: null, pauseReason: null })
    .where(and(eq(linkedinAccounts.paused, true), lte(linkedinAccounts.pausedUntil, now))).returning();
  for (const a of resumed) await log({ accountId: a.id, action: "Pause beendet", detail: "Läuft wieder nach Zeitplan" });

  // Hängende Läufe (z. B. nach Neustart) abschließen
  const stale = new Date(now.getTime() - 8 * 3600_000);
  await db.update(runs).set({ status: "abgebrochen", finishedAt: now, error: "Lauf hing (Neustart?)" })
    .where(and(eq(runs.status, "laeuft"), lt(runs.startedAt, stale)));
  // Verpasste Läufe (Zeitfenster vorbei) überspringen
  await db.update(runs).set({ status: "uebersprungen", finishedAt: now, error: "Zeitfenster verpasst" })
    .where(and(eq(runs.status, "geplant"), eq(runs.manual, false), lt(runs.plannedAt, new Date(now.getTime() - 6 * 3600_000))));

  // Konten in kleinen Gruppen parallel bearbeiten: Ein langsamer Unipile-Aufruf bei einem Konto
  // hält so nicht den Zeitplan aller anderen Konten auf.
  const accounts = await db.select().from(linkedinAccounts);
  let next = 0;
  const worker = async () => {
    while (next < accounts.length) {
      const account = accounts[next++];
      try {
        await tickAccount(account, deps);
      } catch (e) {
        await log({ accountId: account.id, level: "fehler", action: "Fehler im Zeitplaner", detail: (e as Error).message });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(TICK_PARALLEL, accounts.length) }, worker));
}

/** Wie viele Konten der Zeitplaner gleichzeitig bearbeitet */
const TICK_PARALLEL = 5;

async function tickAccount(account: LinkedinAccount, deps: TickDeps) {
  const now = deps.now();
  const provider = providerFor(account, deps.now);

  // Simulator: Antworten abholen, die im echten Betrieb per Webhook kämen
  if (provider.pollEvents) {
    for (const ev of await provider.pollEvents(new Date(now.getTime() - 3 * 86400_000))) {
      if (ev.type === "message") await handleIncomingMessage(account, { ...ev, selfProviderId: null });
      if (ev.type === "relation") await handleNewRelation(account, { providerId: ev.providerId, publicId: ev.publicId, at: ev.at });
    }
  }

  if (account.paused) return;
  await planDay(account, now);

  // Angenommene Einladungen abgleichen, tagsüber alle 3 bis 6 Std.
  const hour = berlinParts(now).hour;
  if (hour >= 7 && hour < 22 && (!account.nextRelationSyncAt || account.nextRelationSyncAt <= now) && !running.has(account.id)) {
    try {
      await syncRelations(account, provider, now, deps.rng);
    } catch (e) {
      await log({ accountId: account.id, level: "warnung", action: "Abgleich Vernetzungen fehlgeschlagen", detail: (e as Error).message });
      await db.update(linkedinAccounts).set({ nextRelationSyncAt: new Date(now.getTime() + randInt(deps.rng, 60, 120) * 60_000) })
        .where(eq(linkedinAccounts.id, account.id));
    }
  }

  if (running.has(account.id)) return;
  const [due] = await db.select().from(runs).where(and(
    eq(runs.accountId, account.id), eq(runs.status, "geplant"), lte(runs.plannedAt, now),
  )).orderBy(runs.plannedAt).limit(1);
  if (!due) return;

  // Freigegebener Probelauf: nur genau die gezeigten Personen, alles andere wird abgewiesen
  const approval = due.approval ?? undefined;
  const runDeps: RunDeps = {
    provider: approval ? new ApprovedOnlyProvider(provider, approval) : provider, now: deps.now, sleep: deps.sleep, rng: deps.rng,
    delayFactor: provider.live ? 1 : deps.simDelayFactor, approval,
  };
  const p = executeRun(due.id, runDeps)
    .catch((e) => log({ accountId: account.id, level: "fehler", action: "Fehler im Lauf", detail: (e as Error).message }))
    .finally(() => running.delete(account.id));
  running.set(account.id, p);
  if (!deps.background) await p;
}

/** Für Tests und sauberes Beenden */
export async function waitForRuns() {
  await Promise.all(running.values());
}

