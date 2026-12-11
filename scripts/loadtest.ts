/**
 * Lasttest (nur Simulation): legt N Konten an und lässt für jedes einen vollen Tageslauf laufen.
 * Misst CPU-Zeit, Speicher und Datenbank-Arbeit je Konto. Sendet nichts.
 * Aufruf: DATABASE_URL=… npx tsx scripts/loadtest.ts 100
 * ACHTUNG: löscht alle Daten in der angegebenen Datenbank.
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db, schema } from "../src/db";
import { DEFAULT_CAMPAIGN_SETTINGS } from "../src/lib/defaults";
import { SAMPLE_CAMPAIGNS } from "./sample-data";
import { executeRun, planManualRun } from "../src/engine/run";
import { SimulatedProvider } from "../src/engine/simulator";
import { syncRelations } from "../src/engine/events";
import { tick } from "../src/engine/scheduler";

const N = Number(process.argv[2] ?? 50);
const CONCURRENT = process.argv[3] === "gleichzeitig";

async function main() {
  if (!/load/.test(process.env.DATABASE_URL ?? "")) throw new Error("Nur gegen eine Lasttest-Datenbank (Name mit 'load')");
  await db.execute(sql`TRUNCATE runs, webhook_events, app_settings, messages, log_entries, blocklist, leads, campaigns, linkedin_accounts, users RESTART IDENTITY CASCADE`);
  const accs: { id: number; campaignId: number }[] = [];
  for (let i = 0; i < N; i++) {
    const [u] = await db.insert(schema.users).values({ email: `last${i}@example.com`, name: `Last ${i}`, passwordHash: "x" }).returning();
    const [a] = await db.insert(schema.linkedinAccounts).values({
      userId: u.id, name: `Konto ${i}`, senderName: "Max Muster", rampStartedAt: new Date("2026-01-01"),
      limits: { invitesPerDay: 25, visitsPerDay: 40, messagesPerDay: 30, rampPerWeek: 0, delayMinSec: 45, delayMaxSec: 150 },
    }).returning();
    const [c] = await db.insert(schema.campaigns).values({
      accountId: a.id, name: "Last", weekdays: [0, 1, 2, 3, 4, 5, 6], searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=last"],
      settings: { ...DEFAULT_CAMPAIGN_SETTINGS, window: { start: "00:00", end: "23:59" },
        visitFollow: { min: 30, max: 40 }, invites: { min: 20, max: 25 }, message1: { max: 15, maxConnectionAgeDays: 14 }, message2: { max: 15, minDaysAfterMessage1: 7 } },
      message1: SAMPLE_CAMPAIGNS.maschinenbau.message1, message2: SAMPLE_CAMPAIGNS.maschinenbau.message2,
    }).returning();
    accs.push({ id: a.id, campaignId: c.id });
  }
  const stat = async () => (await db.execute<{ x: string; r: string; w: string }>(sql`select xact_commit::text x, tup_returned::text r, (tup_inserted+tup_updated)::text w from pg_stat_database where datname = current_database()`))[0];
  const s0 = await stat();
  const cpu0 = process.cpuUsage();
  let peak = 0;
  const timer = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 50);
  const t0 = Date.now();
  const days = 3;
  for (let d = 0; d < days; d++) {
    const now = () => new Date(Date.now() + d * 86400_000);
    const one = async (a: { id: number; campaignId: number }) => {
      const r = await planManualRun(a.id, a.campaignId, now());
      const provider = new SimulatedProvider(a.id, now);
      await executeRun(r.id, { provider, now, sleep: async () => {}, rng: Math.random, delayFactor: 0 });
      const [acc] = await db.select().from(schema.linkedinAccounts).where(sql`id = ${a.id}`);
      await syncRelations(acc, provider, now(), Math.random);
    };
    if (CONCURRENT) await Promise.all(accs.map(one));
    else for (const a of accs) await one(a);
  }
  // Zeitplaner: ein Durchgang über alle Konten (passiert im Betrieb jede Minute)
  const tk0 = Date.now();
  await tick({ now: () => new Date(Date.now() + 5 * 86400_000), rng: Math.random, sleep: async () => {}, simDelayFactor: 0, background: true });
  const tickMs = Date.now() - tk0;
  clearInterval(timer);
  const cpu = process.cpuUsage(cpu0);
  const s1 = await stat();
  const actions = Number((await db.execute<{ n: string }>(sql`select count(*)::text n from log_entries where kind is not null`))[0].n);
  const size = (await db.execute<{ s: string }>(sql`select pg_size_pretty(pg_database_size(current_database())) s`))[0].s;
  const runs = N * days;
  console.log(JSON.stringify({
    konten: N, tage: days, gleichzeitig: CONCURRENT, laeufe: runs, aktionen: actions,
    aktionenJeKontoTag: +(actions / runs).toFixed(1),
    workerCpuMsJeKontoTag: +((cpu.user + cpu.system) / 1000 / runs).toFixed(1),
    dbTransaktionenJeKontoTag: Math.round((Number(s1.x) - Number(s0.x)) / runs),
    dbSchreibzugriffeJeKontoTag: Math.round((Number(s1.w) - Number(s0.w)) / runs),
    spitzeRssMB: Math.round(peak / 1e6), dauerSek: (Date.now() - t0) / 1000, zeitplanerDurchgangMs: tickMs, dbGroesse: size,
  }, null, 1));
  process.exit(0);
}
main();
