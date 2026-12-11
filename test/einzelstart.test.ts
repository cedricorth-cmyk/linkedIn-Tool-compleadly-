import { beforeEach, describe, expect, it } from "vitest";
import { count } from "drizzle-orm";
import { db, schema } from "@/db";
import { executeRun, planManualRun } from "@/engine/run";
import { SimulatedProvider } from "@/engine/simulator";
import { seededRng } from "@/engine/rng";
import { addLead, noSleep, resetDb, setup } from "./helpers";

const { messages, leads } = schema;
const NOW = new Date("2026-12-10T10:00:00Z");

async function run(accountId: number, campaignId: number, only?: "nachricht1" | "besuchen" | "liken") {
  const r = await planManualRun(accountId, campaignId, NOW, only);
  return executeRun(r.id, { provider: new SimulatedProvider(accountId, () => NOW), now: () => NOW, sleep: noSleep, rng: seededRng(3), delayFactor: 0 });
}

beforeEach(resetDb);

describe("Einzelne Funktion starten", () => {
  async function prep() {
    const { account, campaign } = await setup({ settings: { visitFollow: { min: 3, max: 3 }, message1: { max: 5, maxConnectionAgeDays: 14 } } });
    await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - 86400_000) });
    await addLead(account.id, campaign.id, 2, { status: "neu" });
    return { account, campaign };
  }

  it("nur Nachricht 1: es wird gesendet, aber nicht besucht", async () => {
    const { account, campaign } = await prep();
    await run(account.id, campaign.id, "nachricht1");
    expect((await db.select({ n: count() }).from(messages))[0].n).toBe(1);
    const rows = await db.select().from(leads);
    expect(rows.every((l) => l.visitedAt === null)).toBe(true);
  });

  it("nur Besuchen: es wird besucht, aber keine Nachricht gesendet", async () => {
    const { account, campaign } = await prep();
    await run(account.id, campaign.id, "besuchen");
    expect((await db.select({ n: count() }).from(messages))[0].n).toBe(0);
    expect((await db.select().from(leads)).some((l) => l.visitedAt !== null)).toBe(true);
  });
});

describe("Rückmeldung bei leerem Schritt", () => {
  it("schreibt ins Protokoll, warum Liken nichts tun konnte", async () => {
    const { account, campaign } = await setup({ settings: { likePosts: { max: 3 } } });
    await addLead(account.id, campaign.id, 1, { status: "besucht" });
    await run(account.id, campaign.id, "liken" as never);
    const rows = await db.select().from(schema.logEntries);
    const e = rows.find((r) => r.action === "Keine passenden Personen");
    expect(e?.detail).toMatch(/Beiträge liken.*1 bekannte Person/);
  });
});
