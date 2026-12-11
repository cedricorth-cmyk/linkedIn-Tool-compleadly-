import { beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { executeRun, planManualRun } from "@/engine/run";
import { SimulatedProvider } from "@/engine/simulator";
import { seededRng } from "@/engine/rng";
import { parseSource } from "@/lib/lead-source";
import { addLead, noSleep, resetDb, setup } from "./helpers";

const { messages, campaigns, targetAudiences } = schema;
const NOW = new Date("2026-12-10T10:00:00Z");
const DAY = 86400_000;
const OFF = { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 }, invites: { min: 0, max: 0 }, withdraw: { max: 0, olderThanDays: 5 } };

async function run(accountId: number, campaignId: number) {
  const r = await planManualRun(accountId, campaignId, NOW);
  return executeRun(r.id, { provider: new SimulatedProvider(accountId, () => NOW), now: () => NOW, sleep: noSleep, rng: seededRng(3), delayFactor: 0 });
}

beforeEach(resetDb);

describe("Quelle je Funktion", () => {
  it("liest die Quelle", () => {
    expect(parseSource(undefined)).toEqual({ kind: "kampagne" });
    expect(parseSource("zielgruppe:7")).toEqual({ kind: "zielgruppe", audienceId: 7 });
    expect(parseSource("zielgruppe:x")).toEqual({ kind: "kampagne" });
    expect(parseSource("vernetzte")).toEqual({ kind: "vernetzte" });
  });

  async function twoCampaigns(sources?: Record<string, string>) {
    const { account, campaign } = await setup({ settings: { ...OFF, message1: { max: 5, maxConnectionAgeDays: 14 }, ...(sources ? { sources } : {}) } });
    const [other] = await db.insert(campaigns).values({ accountId: account.id, name: "Andere", weekdays: [0], message1: "Hallo {{anrede}}", message2: "Hallo", settings: campaign.settings }).returning();
    const conn = { status: "vernetzt" as const, connectedAt: new Date(NOW.getTime() - DAY) };
    await addLead(account.id, campaign.id, 1, conn);
    await addLead(account.id, other.id, 2, conn);
    return { account, campaign, other };
  }

  it("Standard: Nachricht 1 nur an Personen der eigenen Kampagne", async () => {
    const { account, campaign } = await twoCampaigns();
    await run(account.id, campaign.id);
    expect((await db.select({ n: count() }).from(messages))[0].n).toBe(1);
  });

  it("Quelle „Nur Vernetzte“: auch Personen anderer Kampagnen", async () => {
    const { account, campaign } = await twoCampaigns({ nachricht1: "vernetzte" });
    await run(account.id, campaign.id);
    expect((await db.select({ n: count() }).from(messages))[0].n).toBe(2);
  });

  it("Quelle Zielgruppe: nur Personen aus dieser Zielgruppe", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, message1: { max: 5, maxConnectionAgeDays: 14 } } });
    const [aud] = await db.insert(targetAudiences).values({ accountId: account.id, name: "Z", searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=x"] }).returning();
    await db.update(campaigns).set({ settings: { ...campaign.settings, sources: { nachricht1: `zielgruppe:${aud.id}` } } }).where(eq(campaigns.id, campaign.id));
    const conn = { status: "vernetzt" as const, connectedAt: new Date(NOW.getTime() - DAY) };
    await addLead(account.id, campaign.id, 1, { ...conn, audienceId: aud.id });
    await addLead(account.id, campaign.id, 2, conn);
    await run(account.id, campaign.id);
    expect((await db.select({ n: count() }).from(messages))[0].n).toBe(1);
  });
});

import { autoLimit } from "@/lib/auto-limits";
import { DEFAULT_CAMPAIGN_SETTINGS } from "@/lib/defaults";

describe("Automatik für Liken und Firmen", () => {
  const today = { invites: 6, visits: 20, messages: 10 };
  it("Liken folgt dem Besuchslimit, Firmen höchstens 15", () => {
    const s = { ...DEFAULT_CAMPAIGN_SETTINGS, auto: { liken: true, firmen: true } };
    expect(autoLimit("liken", s, today, 25)).toBe(20);
    expect(autoLimit("firmen", s, today, 25)).toBe(15);
    expect(autoLimit("firmen", s, { ...today, visits: 8 }, 25)).toBe(8);
    expect(autoLimit("liken", DEFAULT_CAMPAIGN_SETTINGS, today, 25)).toBeNull();
  });
});

import { IMPORT_SKIP_REASON } from "@/engine/compleadly-import";

describe("Liken bei importierten Vernetzten", () => {
  async function prep(blockReason?: string) {
    const { account, campaign } = await setup({ settings: { ...OFF, likePosts: { max: 3 }, sources: { liken: "vernetzte" } } });
    const lead = await addLead(account.id, null as never, 1, { status: "vernetzt", providerId: null, skipReason: IMPORT_SKIP_REASON });
    if (blockReason) await db.insert(schema.blocklist).values({ accountId: account.id, profileUrl: lead.profileUrl, publicId: lead.publicId, name: "x", reason: blockReason });
    return { account, campaign, lead };
  }
  const likes = async () => (await db.select().from(schema.logEntries)).filter((e) => e.kind === "like").length;

  it("liked nach Nachladen der ID, trotz Sperre „bereits über CompLeadly kontaktiert“", async () => {
    const { account, campaign } = await prep("Bereits über CompLeadly kontaktiert");
    await run(account.id, campaign.id);
    expect(await likes()).toBe(1);
  });

  it("liked nicht bei Absage-Sperre", async () => {
    const { account, campaign } = await prep("Absage per Antwort");
    await run(account.id, campaign.id);
    expect(await likes()).toBe(0);
  });
});
