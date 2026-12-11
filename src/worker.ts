/**
 * Hintergrund-Prozess: führt den Zeitplan aus, auch wenn niemand die App offen hat.
 * Start: npm run worker (auf dem Server als eigener Container)
 */
import "dotenv/config";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { tick, waitForRuns } from "./engine/scheduler";
import { requestStop } from "./engine/run";

const INTERVAL_MS = 60_000;
const LOCK_ID = 4_711_001;
let stopping = false;

async function main() {
  // Nur ein Worker gleichzeitig (Schutz vor doppeltem Versand)
  const [lock] = await db.execute<{ ok: boolean }>(sql`select pg_try_advisory_lock(${LOCK_ID}) as ok`);
  if (!lock?.ok) {
    console.error("Ein anderer Worker läuft bereits. Beende.");
    process.exit(1);
  }
  const simDelayFactor = Number(process.env.SIM_DELAY_FACTOR ?? 0.02);
  console.log(`Worker gestartet (Modus: ${process.env.LINKEDIN_MODE === "live" ? "live möglich" : "nur Simulation"})`);
  while (!stopping) {
    try {
      await tick({ now: () => new Date(), rng: Math.random, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), simDelayFactor, background: true });
    } catch (e) {
      console.error("Tick fehlgeschlagen:", e);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    stopping = true;
    requestStop();
    console.log("Beende, warte auf laufende Läufe …");
    await waitForRuns();
    process.exit(0);
  });
}

main();
