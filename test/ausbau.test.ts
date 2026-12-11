import { beforeEach, describe, expect, it } from "vitest";
import { and, count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { executeRun, planManualRun } from "@/engine/run";
import { SimulatedProvider } from "@/engine/simulator";
import { seededRng } from "@/engine/rng";
import { setSetting } from "@/engine/settings";
import { dryRun } from "@/engine/dryrun";
import { ApprovedOnlyProvider, NotApproved } from "@/engine/approved";
import { importCompleadlyRecords } from "@/engine/compleadly-import";
import { parseCompleadlyFile } from "@/lib/compleadly";
import { addLead, noSleep, resetDb, setup } from "./helpers";

const { leads, messages, runs, blocklist, campaigns } = schema;
const NOW = new Date("2026-12-10T10:00:00Z");
const OFF = { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 }, invites: { min: 0, max: 0 }, withdraw: { max: 0, olderThanDays: 5 } };

async function run(accountId: number, campaignId: number, now = NOW) {
  const r = await planManualRun(accountId, campaignId, now);
  return executeRun(r.id, { provider: new SimulatedProvider(accountId, () => now), now: () => now, sleep: noSleep, rng: seededRng(3), delayFactor: 0 });
}

const n = async (q: Promise<{ n: number }[]>) => (await q)[0].n;

beforeEach(resetDb);

describe("Not-Aus und Probelauf", () => {
  it("Not-Aus verhindert jeden Lauf", async () => {
    const { account, campaign } = await setup();
    await setSetting("notaus", { active: true, by: "Test", at: NOW.toISOString() });
    const res = await run(account.id, campaign.id);
    expect(res?.status).toBe("uebersprungen");
    expect(await n(db.select({ n: count() }).from(leads))).toBe(0);
  });

  it("Probelauf zeigt Aktionen, ändert aber nichts", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 5, max: 5 } } });
    await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - 86400_000) });
    const saved = await dryRun(account, campaign.id, NOW);
    expect(saved.status).toBe("probelauf");
    expect((saved.details ?? []).some((d) => d.step === "Nachricht 1")).toBe(true);
    expect((saved.details ?? []).some((d) => d.step === "Besuchen")).toBe(true);
    // Nichts gespeichert außer dem Probelauf selbst
    expect(await n(db.select({ n: count() }).from(leads))).toBe(1);
    expect(await n(db.select({ n: count() }).from(messages))).toBe(0);
    expect(await n(db.select({ n: count() }).from(runs))).toBe(1);
  });

  it("Probelauf funktioniert auch bei gestoppter Kampagne und lässt sie gestoppt", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 5, max: 5 } } });
    await db.update(campaigns).set({ active: false }).where(eq(campaigns.id, campaign.id));
    await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - 86400_000) });
    const saved = await dryRun(account, campaign.id, NOW);
    expect((saved.details ?? []).some((d) => d.step === "Nachricht 1")).toBe(true);
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(c.active).toBe(false);
  });
});

describe("Zielgruppe", () => {
  it("geht zum nächsten Suchlink, wenn einer ausgeschöpft ist", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 10, max: 10 } }, limits: { visitsPerDay: 200 } });
    await db.update(campaigns).set({ searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=a", "https://www.linkedin.com/search/results/people/?keywords=b"], searchCursor: "30" })
      .where(eq(campaigns.id, campaign.id));
    await run(account.id, campaign.id);
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(c.searchIndex).toBe(1);
    expect(await n(db.select({ n: count() }).from(leads))).toBeGreaterThan(0);
  });
});

describe("Nachrichtentexte", () => {
  it("überspringt Nachricht 1 ohne Text", async () => {
    const { account, campaign } = await setup({ settings: OFF });
    await db.update(campaigns).set({ message1: "" }).where(eq(campaigns.id, campaign.id));
    await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - 86400_000) });
    await run(account.id, campaign.id);
    expect(await n(db.select({ n: count() }).from(messages))).toBe(0);
  });
});

describe("CompLeadly-Import", () => {
  const data = JSON.stringify({
    contacts: [
      { profile_link_linkedin: "https://www.linkedin.com/in/frisch-vernetzt", first_name: "Petra", last_name: "Frisch", gender: 1, connected: true, connected_since: Math.floor((NOW.getTime() - 3 * 86400_000) / 1000) },
      { profile_link_linkedin: "https://www.linkedin.com/in/alt-vernetzt", first_name: "Klaus", last_name: "Alt", gender: 2, connected: true, connected_since: Math.floor((NOW.getTime() - 60 * 86400_000) / 1000) },
      { profile_link_linkedin: "https://www.linkedin.com/in/nicht-vernetzt", first_name: "Jens", last_name: "Offen", connected: false },
    ],
    profiles: [
      { profile_link_linkedin: "https://www.linkedin.com/in/hat-geantwortet", full_name: "Anna Antwort", contactDegree: 1, lastMessageFrom: "Anna Antwort", lastMessageFromUser: false,
        messages: [
          { messageSentFrom: "Max Muster", messageText: "Hallo Frau Antwort", timestamp: Math.floor((NOW.getTime() - 5 * 86400_000) / 1000) },
          { messageSentFrom: "Anna Antwort", messageText: "Danke, gern", timestamp: Math.floor((NOW.getTime() - 4 * 86400_000) / 1000) },
        ] },
    ],
  });

  it("übernimmt standardmäßig alles als gesperrt, mit Verlauf", async () => {
    const { account } = await setup();
    const { records } = parseCompleadlyFile(data);
    const r = await importCompleadlyRecords(account.id, records, { campaignId: null, continueSequences: false, now: NOW });
    expect(r).toMatchObject({ imported: 4, continued: 0, blocked: 4 });
    const [anna] = await db.select().from(leads).where(eq(leads.publicId, "hat-geantwortet"));
    expect(anna.status).toBe("geantwortet");
    expect(await db.select().from(messages).where(eq(messages.leadId, anna.id))).toHaveLength(2);
    // Zweiter Import ändert nichts
    const again = await importCompleadlyRecords(account.id, records, { campaignId: null, continueSequences: false, now: NOW });
    expect(again).toMatchObject({ imported: 0, known: 4, blocked: 0 });
  });

  it("setzt frisch Vernetzte fort: Nachricht 1 geht raus, sonst niemand wird angeschrieben", async () => {
    const { account, campaign } = await setup({ settings: OFF });
    const { records } = parseCompleadlyFile(data);
    const r = await importCompleadlyRecords(account.id, records, { campaignId: campaign.id, continueSequences: true, now: NOW });
    expect(r.continued).toBe(1);
    await run(account.id, campaign.id);
    const sent = await db.select({ publicId: leads.publicId }).from(messages).innerJoin(leads, eq(messages.leadId, leads.id))
      .where(and(eq(messages.direction, "raus"), eq(messages.kind, "nachricht1"), eq(messages.body, messages.body)));
    const fresh = sent.filter((s) => s.publicId === "frisch-vernetzt");
    expect(fresh).toHaveLength(1);
    const [petra] = await db.select().from(leads).where(eq(leads.publicId, "frisch-vernetzt"));
    expect(petra.status).toBe("nachricht1");
    const blocked = await db.select().from(blocklist).where(eq(blocklist.accountId, account.id));
    expect(blocked.map((b) => b.publicId).sort()).toEqual(["alt-vernetzt", "hat-geantwortet", "nicht-vernetzt"]);
  });
});

describe("Version 2 und InMails", () => {
  it("liked Beiträge vernetzter Kontakte nur einmal je Person und im Limit", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, message1: { max: 0, maxConnectionAgeDays: 14 }, message2: { max: 0, minDaysAfterMessage1: 7 }, likePosts: { max: 3 } } });
    for (let i = 1; i <= 8; i++) await addLead(account.id, campaign.id, i, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - i * 86400_000) });
    const r1 = await run(account.id, campaign.id);
    expect(r1?.summary.geliked).toBeLessThanOrEqual(3);
    expect(r1?.summary.geliked).toBeGreaterThan(0);
    const r2 = await run(account.id, campaign.id, new Date(NOW.getTime() + 3600_000));
    expect(Number(r1?.summary.geliked ?? 0) + Number(r2?.summary.geliked ?? 0)).toBeLessThanOrEqual(3);
  });

  it("folgt jeder Unternehmensseite nur einmal", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, followCompany: { max: 10 } } });
    for (let i = 1; i <= 4; i++) await addLead(account.id, campaign.id, i, { status: "besucht", companyProviderId: "FIRMA1", visitedAt: NOW });
    const r = await run(account.id, campaign.id);
    expect(r?.summary.firmenGefolgt).toBe(1);
  });

  it("schickt InMails nur an offene Profile, je Person einmal, und lädt diese nicht ein", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, invites: { min: 5, max: 5 }, inmail: { max: 5 } } });
    await db.update(campaigns).set({ inmailSubject: "Kurze Frage", inmailText: "Hallo {{anrede}}, …" }).where(eq(campaigns.id, campaign.id));
    const visited = new Date(NOW.getTime() - 5 * 3600_000);
    const open = await addLead(account.id, campaign.id, 1, { status: "besucht", openProfile: true, visitedAt: visited });
    const closed = await addLead(account.id, campaign.id, 2, { status: "besucht", openProfile: false, visitedAt: visited });
    const r = await run(account.id, campaign.id);
    expect(r?.summary.inmails).toBe(1);
    const [o] = await db.select().from(leads).where(eq(leads.id, open.id));
    const [c] = await db.select().from(leads).where(eq(leads.id, closed.id));
    expect(o.status).toBe("inmail");
    expect(c.status).toBe("eingeladen");
    await run(account.id, campaign.id, new Date(NOW.getTime() + 3600_000));
    expect(await db.select().from(messages).where(and(eq(messages.leadId, open.id), eq(messages.kind, "inmail")))).toHaveLength(1);
  });
});

describe("Freigegebener Probelauf", () => {
  it("echter Lauf bearbeitet genau die Personen aus dem Probelauf, keine neuen", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 3, max: 3 } }, limits: { visitsPerDay: 50 } });
    await db.update(campaigns).set({ searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=a"] }).where(eq(campaigns.id, campaign.id));
    const [acc] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    const probe = await dryRun(acc, campaign.id, NOW);
    const approved = probe.approval!.profiles;
    expect(approved.length).toBe(3);
    expect(probe.approval!.fromRunId).toBe(probe.id);
    // Danach taucht jemand Neues auf, der im Probelauf nicht gezeigt wurde und vorn in der Warteschlange stünde
    await addLead(account.id, campaign.id, 99, { status: "neu", createdAt: new Date("2020-01-01") });

    const r = await planManualRun(account.id, campaign.id, NOW);
    await db.update(runs).set({ approval: probe.approval }).where(eq(runs.id, r.id));
    const [withApproval] = await db.select().from(runs).where(eq(runs.id, r.id));
    const sim = new SimulatedProvider(account.id, () => NOW);
    const res = await executeRun(r.id, {
      provider: new ApprovedOnlyProvider(sim, withApproval.approval!), approval: withApproval.approval!,
      now: () => NOW, sleep: noSleep, rng: seededRng(9), delayFactor: 0,
    });
    expect(res?.status).toBe("fertig");
    const visited = await db.select().from(leads).where(and(eq(leads.accountId, account.id), eq(leads.status, "besucht")));
    expect(visited.map((l) => l.providerId).sort()).toEqual(approved.map((p) => p.providerId).sort());
    // Keine weiteren Suchtreffer angelegt: 3 freigegebene + der später hinzugefügte
    expect(await n(db.select({ n: count() }).from(leads))).toBe(4);
  });

  it("Schutznetz: Aktion an nicht freigegebener Person wird abgewiesen", async () => {
    const sim = new SimulatedProvider(1, () => NOW);
    const p = new ApprovedOnlyProvider(sim, { fromRunId: 1, profiles: [], companies: [] });
    await expect(p.invite("fremd")).rejects.toBeInstanceOf(NotApproved);
    await expect(p.sendMessage("fremd", null, "x")).rejects.toBeInstanceOf(NotApproved);
    await expect(p.search()).rejects.toBeInstanceOf(NotApproved);
  });
});

describe("Zielgruppen", () => {
  it("überspringt Sales-Navigator-Links ohne Sales-Navigator-Abo und nutzt den nächsten Link", async () => {
    const { account, campaign } = await setup({ settings: { ...OFF, visitFollow: { min: 3, max: 3 } }, limits: { visitsPerDay: 50 } });
    await db.update(campaigns).set({ searchUrls: ["https://www.linkedin.com/sales/search/people?query=x", "https://www.linkedin.com/search/results/people/?keywords=b"] })
      .where(eq(campaigns.id, campaign.id));
    await run(account.id, campaign.id);
    const [c] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(c.searchIndex).toBeGreaterThanOrEqual(1);
    expect(await n(db.select({ n: count() }).from(leads))).toBeGreaterThan(0);
  });
});
