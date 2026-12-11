import { beforeEach, describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { executeRun, planManualRun } from "@/engine/run";
import { SimulatedProvider, simAcceptedAt } from "@/engine/simulator";
import { seededRng } from "@/engine/rng";
import { genderSkip, headlineSkip, messageSkip, parseWords, profileSkip } from "@/engine/filters";
import { addLead, noSleep, resetDb, setup } from "./helpers";

const { leads, messages, campaigns } = schema;
const NOW = new Date("2026-12-10T10:00:00Z");
const DAY = 86400_000;
const OFF = { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 }, invites: { min: 0, max: 0 }, withdraw: { max: 0, olderThanDays: 5 } };

async function run(accountId: number, campaignId: number, now = NOW) {
  const r = await planManualRun(accountId, campaignId, now);
  return executeRun(r.id, { provider: new SimulatedProvider(accountId, () => now), now: () => now, sleep: noSleep, rng: seededRng(3), delayFactor: 0 });
}

beforeEach(resetDb);

describe("Filter (rein)", () => {
  it("zerlegt Wortlisten und prüft die Überschrift", () => {
    expect(parseWords("Student, Praktikant;  CEO\n")).toEqual(["student", "praktikant", "ceo"]);
    expect(headlineSkip({ excludeWords: ["student"] }, "Werkstudent bei X")).toMatch(/student/);
    expect(headlineSkip({ requireWords: ["geschäftsführer", "inhaber"] }, "Inhaber der Muster GmbH")).toBeNull();
    expect(headlineSkip({ requireWords: ["geschäftsführer"] }, "Einkauf")).toMatch(/Pflichtwort/);
    // Unbekannte Überschrift: nicht vorab aussortieren
    expect(headlineSkip({ requireWords: ["ceo"] }, null)).toBeNull();
  });

  it("Kontakte, Follower und Premium nur prüfen, wenn LinkedIn sie liefert", () => {
    const adv = { minConnections: 100, minFollowers: 50, skipNonPremium: true };
    expect(profileSkip(adv, { premium: null, connections: null, followers: null, headline: null })).toBeNull();
    expect(profileSkip(adv, { premium: false, connections: 500, followers: 500, headline: null })).toBe("kein Premium");
    expect(profileSkip(adv, { premium: true, connections: 20, followers: 500, headline: null })).toMatch(/Kontakte/);
    expect(profileSkip(adv, { premium: true, connections: 200, followers: 10, headline: null })).toMatch(/Follower/);
    expect(messageSkip({ messageExcludeWords: ["recruit"] }, { headline: "Senior Recruiter", company: null })).toMatch(/recruit/);
  });

  it("Geschlechtsfilter", () => {
    expect(genderSkip(undefined, null)).toBeNull();
    expect(genderSkip({ gender: "alle" }, null)).toBeNull();
    expect(genderSkip({ gender: "bekannt" }, "w")).toBeNull();
    expect(genderSkip({ gender: "bekannt" }, null)).toBe("Geschlecht unsicher");
    expect(genderSkip({ gender: "m" }, "w")).toMatch(/Männer/);
    expect(genderSkip({ gender: "w" }, "w")).toBeNull();
  });
});

describe("Erweiterte Einstellungen im Lauf", () => {
  it("besucht Profile mit Ausschlusswort gar nicht erst", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 5, max: 5 }, advanced: { excludeWords: ["student"] } } });
    await db.update(campaigns).set({ searchUrls: [] }).where(eq(campaigns.id, campaign.id));
    const l = await addLead(account.id, campaign.id, 1, { headline: "Werkstudent Vertrieb" });
    await run(account.id, campaign.id);
    const [after] = await db.select().from(leads).where(eq(leads.id, l.id));
    expect(after.visitedAt).toBeNull();
    expect(after.skipReason).toMatch(/student/);
  });

  it("folgt nicht, wenn Folgen aus ist", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 3, max: 3 }, skipWithoutPhoto: false, advanced: { follow: false } } });
    await db.update(campaigns).set({ searchUrls: [] }).where(eq(campaigns.id, campaign.id));
    for (const i of [1, 2, 3]) await addLead(account.id, campaign.id, i, {});
    await run(account.id, campaign.id);
    const rows = await db.select().from(leads);
    expect(rows.filter((r) => r.visitedAt).length).toBeGreaterThan(0);
    expect(rows.every((r) => r.followedAt === null)).toBe(true);
  });

  it("zieht nur selbst verschickte Einladungen zurück, wenn so eingestellt", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, withdraw: { max: 10, olderThanDays: 5 }, advanced: { withdrawOnlyOwn: true } } });
    const old = new Date(NOW.getTime() - 20 * DAY);
    // IDs wählen, die der Simulator nie als angenommen meldet
    const ids = Array.from({ length: 200 }, (_, i) => `ACoNEVER${i}`).filter((id) => simAcceptedAt(id, old) === null).slice(0, 2);
    const own = await addLead(account.id, campaign.id, 1, { status: "eingeladen", invitationId: "INV1", invitedAt: old, providerId: ids[0] });
    const fremd = await addLead(account.id, campaign.id, 2, { status: "eingeladen", invitationId: "INV2", invitedAt: old, providerId: ids[1], source: "compleadly_import" });
    await run(account.id, campaign.id);
    const [a] = await db.select().from(leads).where(eq(leads.id, own.id));
    const [b] = await db.select().from(leads).where(eq(leads.id, fremd.id));
    expect(a.status).toBe("zurueckgezogen");
    expect(b.status).toBe("eingeladen");
  });

  it("schickt keine Kampagnennachricht bei Ausschlusswort", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, advanced: { messageExcludeWords: ["recruit"] } } });
    await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - DAY), headline: "Recruiterin" });
    await addLead(account.id, campaign.id, 2, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - DAY), headline: "Geschäftsführer" });
    await run(account.id, campaign.id);
    expect((await db.select({ n: count() }).from(messages))[0].n).toBe(1);
  });

  it("schaltet die Kampagne ab, wenn die Zielgruppe durch ist", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 5, max: 5 }, advanced: { onExhausted: "abschalten" } } });
    await db.update(campaigns).set({ searchCursor: "30" }).where(eq(campaigns.id, campaign.id));
    await run(account.id, campaign.id);
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(c.active).toBe(false);
  });

  it("lässt die Kampagne an, wenn nur gemeldet werden soll", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 5, max: 5 } } });
    await db.update(campaigns).set({ searchCursor: "30" }).where(eq(campaigns.id, campaign.id));
    await run(account.id, campaign.id);
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(c.active).toBe(true);
  });
});

describe("Automatisches Tageslimit", () => {
  it("rechnet Besuche aus dem Einladungsziel", async () => {
    const { autoVisitCount, autoLimit } = await import("@/lib/auto-limits");
    expect(autoVisitCount(40, 6)).toBe(11);
    expect(autoVisitCount(8, 6)).toBe(8);
    expect(autoVisitCount(20, 0)).toBe(20);
    const s = { invites: { min: 1, max: 3 }, auto: { besuchen: true } } as never;
    expect(autoLimit("besuchen", s, { invites: 10, visits: 30, messages: 5 }, 25)).toBe(8);
    expect(autoLimit("einladen", s, { invites: 10, visits: 30, messages: 5 }, 25)).toBeNull();
  });

  it("nutzt im Lauf das Konto-Limit statt der Kampagnenwerte", async () => {
    const { account, campaign } = await setup({ limits: { visitsPerDay: 4 }, settings: { ...OFF, skipWithoutPhoto: false, auto: { besuchen: true } } });
    await db.update(campaigns).set({ searchUrls: [] }).where(eq(campaigns.id, campaign.id));
    for (const i of [1, 2, 3, 4, 5, 6]) await addLead(account.id, campaign.id, i, {});
    await run(account.id, campaign.id);
    const rows = await db.select().from(leads);
    // Kampagne steht auf 0 Besuche, automatisch gilt das Konto-Limit (4)
    expect(rows.filter((r) => r.visitedAt).length).toBe(4);
  });
});

describe("Reihenfolge der Schritte", () => {
  it("kürzt weitere Durchgänge um das Erledigte", async () => {
    const { reduceForRepeat, stepOrder } = await import("@/lib/step-order");
    expect(stepOrder({})[0]).toBe("profilbesucher");
    expect(stepOrder({ order: ["zurueckziehen", "quatsch", "besuchen"] })).toEqual(["zurueckziehen", "besuchen"]);
    const s = { visitFollow: { min: 3, max: 5 } } as never;
    expect((reduceForRepeat("besuchen", s, 4) as { visitFollow: unknown }).visitFollow).toEqual({ min: 0, max: 1 });
  });

  it("führt doppelte Funktionen nur bis zum gemeinsamen Limit aus", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, skipWithoutPhoto: false, visitFollow: { min: 3, max: 3 }, order: ["besuchen", "besuchen"] } });
    await db.update(campaigns).set({ searchUrls: [] }).where(eq(campaigns.id, campaign.id));
    for (const i of [1, 2, 3, 4, 5, 6]) await addLead(account.id, campaign.id, i, {});
    await run(account.id, campaign.id);
    const rows = await db.select().from(leads);
    expect(rows.filter((r) => r.visitedAt).length).toBe(3);
  });
});
