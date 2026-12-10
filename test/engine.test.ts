import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { executeRun, planManualRun } from "@/engine/run";
import { handleIncomingMessage, handleNewRelation } from "@/engine/events";
import { SimulatedProvider } from "@/engine/simulator";
import { seededRng } from "@/engine/rng";
import { planDay, plannedStart, tick } from "@/engine/scheduler";
import { berlinTime } from "@/engine/time";
import { addLead, noSleep, resetDb, setup } from "./helpers";

const { leads, messages, runs, logEntries, linkedinAccounts, blocklist } = schema;

const NOW = new Date("2026-12-10T10:00:00Z");

function deps(accountId: number, now: Date) {
  return {
    provider: new SimulatedProvider(accountId, () => now),
    now: () => now, sleep: noSleep, rng: seededRng(7), delayFactor: 0,
  };
}

async function run(accountId: number, campaignId: number, now: Date) {
  const r = await planManualRun(accountId, campaignId, now);
  return executeRun(r.id, deps(accountId, now));
}

async function countKind(accountId: number, kind: string) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(logEntries)
    .where(and(eq(logEntries.accountId, accountId), eq(logEntries.kind, kind)));
  return r.n;
}

beforeEach(resetDb);
afterEach(() => {
  delete process.env.SIM_FAILURE;
});

describe("Lauf", () => {
  it("besucht Profile aus der Suche, hält Tageslimits ein und lädt nicht sofort nach dem Besuch ein", async () => {
    const { account, campaign } = await setup();
    const res = await run(account.id, campaign.id, NOW);
    expect(res?.status).toBe("fertig");
    const visits = await countKind(account.id, "besuch");
    expect(visits).toBeGreaterThan(0);
    expect(visits).toBeLessThanOrEqual(10); // Konto-Limit Besuche
    // Zielgruppen-Einladungen erst 2 Std. nach dem Besuch; nur Profilbesucher (max. 5) werden sofort eingeladen
    const invited = await db.select().from(leads).where(and(eq(leads.accountId, account.id), eq(leads.status, "eingeladen")));
    expect(invited.every((l) => l.source === "profilbesucher")).toBe(true);
    expect(invited.length).toBeLessThanOrEqual(5);
  });

  it("lädt später besuchte Personen ein, aber nie mehr als das Tageslimit", async () => {
    const { account, campaign } = await setup({ limits: { invitesPerDay: 3 } });
    await run(account.id, campaign.id, NOW);
    await run(account.id, campaign.id, new Date(NOW.getTime() + 3 * 3600_000));
    await run(account.id, campaign.id, new Date(NOW.getTime() + 5 * 3600_000));
    expect(await countKind(account.id, "einladung")).toBe(3);
  });

  it("steigert das Limit jede Woche", async () => {
    const { account, campaign } = await setup({
      limits: { invitesPerDay: 2, rampPerWeek: 2 }, rampStartedAt: new Date(NOW.getTime() - 15 * 86400_000),
    });
    for (let i = 0; i < 10; i++) await addLead(account.id, campaign.id, i, { status: "besucht", visitedAt: new Date(NOW.getTime() - 86400_000), hasPhoto: true });
    await run(account.id, campaign.id, NOW);
    // 2 + 2 volle Wochen * 2 = 6
    expect(await countKind(account.id, "einladung")).toBeLessThanOrEqual(6);
    expect(await countKind(account.id, "einladung")).toBeGreaterThanOrEqual(5);
  });

  it("überspringt Personen auf der Sperrliste und ohne Foto", async () => {
    const { account, campaign } = await setup({ settings: { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 } } });
    const day = new Date(NOW.getTime() - 86400_000);
    const blocked = await addLead(account.id, campaign.id, 1, { status: "besucht", visitedAt: day });
    const noPhoto = await addLead(account.id, campaign.id, 2, { status: "besucht", visitedAt: day, hasPhoto: false });
    const ok = await addLead(account.id, campaign.id, 3, { status: "besucht", visitedAt: day });
    await db.insert(blocklist).values({ accountId: account.id, profileUrl: "https://www.linkedin.com/in/x", publicId: blocked.publicId, reason: "CompLeadly" });
    await run(account.id, campaign.id, NOW);
    const get = async (id: number) => (await db.select().from(leads).where(eq(leads.id, id)))[0];
    expect((await get(blocked.id)).status).toBe("gesperrt");
    expect((await get(noPhoto.id)).status).toBe("besucht");
    expect((await get(ok.id)).status).toBe("eingeladen");
  });

  it("zieht alte Einladungen zurück", async () => {
    const { account, campaign } = await setup({ settings: { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 }, invites: { min: 0, max: 0 } } });
    // Provider-ID so gewählt, dass der Simulator die Einladung nicht annimmt
    let old = null;
    for (let i = 0; i < 50 && !old; i++) {
      const { simAcceptedAt } = await import("@/engine/simulator");
      if (!simAcceptedAt(`ACoOLD${i}xxxxxxxxx`, new Date(0))) {
        old = await addLead(account.id, campaign.id, 100 + i, { providerId: `ACoOLD${i}xxxxxxxxx`, status: "eingeladen", invitationId: `INV${i}`, invitedAt: new Date(NOW.getTime() - 6 * 86400_000) });
      }
    }
    const fresh = await addLead(account.id, campaign.id, 2, { status: "eingeladen", invitationId: "INV-new", invitedAt: new Date(NOW.getTime() - 86400_000) });
    await run(account.id, campaign.id, NOW);
    const [o] = await db.select().from(leads).where(eq(leads.id, old!.id));
    const [f] = await db.select().from(leads).where(eq(leads.id, fresh.id));
    expect(o.status).toBe("zurueckgezogen");
    expect(f.status).not.toBe("zurueckgezogen");
  });

  it("schickt Nachricht 1 genau einmal, nur an frische Kontakte ohne Verlauf, mit richtiger Anrede", async () => {
    const { account, campaign } = await setup({ settings: { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 }, invites: { min: 0, max: 0 } } });
    const fresh = await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - 2 * 86400_000), lastName: "Müller" });
    const old = await addLead(account.id, campaign.id, 2, { status: "vernetzt", connectedAt: new Date(NOW.getTime() - 20 * 86400_000) });
    await run(account.id, campaign.id, NOW);
    await run(account.id, campaign.id, new Date(NOW.getTime() + 3600_000));
    const m = await db.select().from(messages).where(eq(messages.leadId, fresh.id));
    expect(m).toHaveLength(1);
    expect(m[0].body.startsWith("Hallo Herr Müller,")).toBe(true);
    expect(m[0].body.endsWith("Max Muster")).toBe(true);
    expect(await db.select().from(messages).where(eq(messages.leadId, old.id))).toHaveLength(0);
  });

  it("schickt Nachricht 2 frühestens nach 7 Tagen und nie nach einer Antwort", async () => {
    const { account, campaign } = await setup({ settings: { visitFollow: { min: 0, max: 0 }, visitorInvites: { max: 0 }, invites: { min: 0, max: 0 } } });
    const { simReply } = await import("@/engine/simulator");
    const m1 = new Date(NOW.getTime() - 8 * 86400_000);
    let pid = "";
    for (let i = 0; !pid; i++) if (!simReply(`ACoQUIET${i}xxxxxxx`, m1)) pid = `ACoQUIET${i}xxxxxxx`;
    const ready = await addLead(account.id, campaign.id, 1, { status: "nachricht1", message1At: m1, providerId: pid });
    const early = await addLead(account.id, campaign.id, 2, { status: "nachricht1", message1At: new Date(NOW.getTime() - 3 * 86400_000) });
    const replied = await addLead(account.id, campaign.id, 3, { status: "nachricht1", message1At: new Date(NOW.getTime() - 9 * 86400_000) });
    await handleIncomingMessage(account, { externalId: "x1", chatId: null, senderProviderId: replied.providerId!, text: "Ja", at: NOW });
    await run(account.id, campaign.id, NOW);
    const kinds = async (id: number) => (await db.select().from(messages).where(eq(messages.leadId, id))).map((m) => m.kind);
    expect(await kinds(ready.id)).toContain("nachricht2");
    expect(await kinds(early.id)).not.toContain("nachricht2");
    expect(await kinds(replied.id)).not.toContain("nachricht2");
  });

  it("verhindert doppelte Nachrichten auch auf Datenbank-Ebene", async () => {
    const { account, campaign } = await setup();
    const lead = await addLead(account.id, campaign.id, 1, {});
    await db.insert(messages).values({ leadId: lead.id, direction: "raus", kind: "nachricht1", body: "a" });
    await expect(db.insert(messages).values({ leadId: lead.id, direction: "raus", kind: "nachricht1", body: "b" })).rejects.toThrow();
  });

  it("pausiert das Konto 48 bis 72 Std., wenn LinkedIn einschränkt", async () => {
    const { account, campaign } = await setup();
    process.env.SIM_FAILURE = "restricted";
    const res = await run(account.id, campaign.id, NOW);
    expect(res?.status).toBe("abgebrochen");
    const [a] = await db.select().from(linkedinAccounts).where(eq(linkedinAccounts.id, account.id));
    expect(a.paused).toBe(true);
    const hours = (a.pausedUntil!.getTime() - NOW.getTime()) / 3600_000;
    expect(hours).toBeGreaterThanOrEqual(48);
    expect(hours).toBeLessThanOrEqual(72);
  });

  it("läuft nicht, wenn das Konto pausiert ist", async () => {
    const { account, campaign } = await setup();
    await db.update(linkedinAccounts).set({ paused: true }).where(eq(linkedinAccounts.id, account.id));
    const res = await run(account.id, campaign.id, NOW);
    expect(res?.status).toBe("uebersprungen");
    expect(await countKind(account.id, "besuch")).toBe(0);
  });
});

describe("Ereignisse", () => {
  it("stoppt bei Antwort und sperrt bei Absage", async () => {
    const { account, campaign } = await setup();
    const a = await addLead(account.id, campaign.id, 1, { status: "nachricht1", message1At: NOW });
    const b = await addLead(account.id, campaign.id, 2, { status: "nachricht1", message1At: NOW });
    await handleIncomingMessage(account, { externalId: "m1", chatId: "c1", senderProviderId: a.providerId!, text: "Gerne, schicken Sie mir den Leitfaden.", at: NOW });
    await handleIncomingMessage(account, { externalId: "m2", chatId: "c2", senderProviderId: b.providerId!, text: "Kein Interesse, bitte keine weiteren Nachrichten.", at: NOW });
    // doppelter Webhook wird ignoriert
    await handleIncomingMessage(account, { externalId: "m1", chatId: "c1", senderProviderId: a.providerId!, text: "Gerne", at: NOW });
    const [la] = await db.select().from(leads).where(eq(leads.id, a.id));
    const [lb] = await db.select().from(leads).where(eq(leads.id, b.id));
    expect(la.status).toBe("geantwortet");
    expect(lb.status).toBe("gesperrt");
    expect(await db.select().from(blocklist).where(eq(blocklist.publicId, b.publicId!))).toHaveLength(1);
    expect(await db.select().from(messages).where(eq(messages.leadId, a.id))).toHaveLength(1);
  });

  it("ignoriert eigene Nachrichten", async () => {
    const { account, campaign } = await setup();
    const a = await addLead(account.id, campaign.id, 1, { status: "nachricht1", message1At: NOW });
    const r = await handleIncomingMessage(account, { externalId: "m1", chatId: "c1", senderProviderId: "SELF", selfProviderId: "SELF", text: "Hallo", at: NOW });
    expect(r).toEqual({ ignored: "eigene Nachricht" });
    const [la] = await db.select().from(leads).where(eq(leads.id, a.id));
    expect(la.status).toBe("nachricht1");
  });

  it("markiert angenommene Einladungen als vernetzt", async () => {
    const { account, campaign } = await setup();
    const a = await addLead(account.id, campaign.id, 1, { status: "eingeladen" });
    await handleNewRelation(account, { providerId: a.providerId!, publicId: null, at: NOW });
    const [la] = await db.select().from(leads).where(eq(leads.id, a.id));
    expect(la.status).toBe("vernetzt");
    expect(la.connectedAt?.toISOString()).toBe(NOW.toISOString());
  });
});

describe("Zeitplan", () => {
  it("plant nur an den eingestellten Wochentagen, innerhalb des Zeitfensters", async () => {
    const { account, campaign } = await setup();
    await db.update(schema.campaigns).set({ weekdays: [4], settings: { ...campaign.settings, window: { start: "08:30", end: "18:00" } } }).where(eq(schema.campaigns.id, campaign.id));
    // 10.12.2026 ist ein Donnerstag
    await planDay(account, NOW);
    await planDay(account, new Date("2026-12-11T09:00:00Z"));
    const rows = await db.select().from(runs).where(eq(runs.accountId, account.id));
    expect(rows).toHaveLength(1);
    expect(rows[0].day).toBe("2026-12-10");
    expect(rows[0].plannedAt >= berlinTime("2026-12-10", "08:30")).toBe(true);
    expect(rows[0].plannedAt <= berlinTime("2026-12-10", "16:00")).toBe(true);
    // zweimal planen ergibt keinen zweiten Lauf
    await planDay(account, NOW);
    expect(await db.select().from(runs).where(eq(runs.accountId, account.id))).toHaveLength(1);
  });

  it("startet fällige Läufe und beendet abgelaufene Pausen", async () => {
    const { account, campaign } = await setup();
    await db.update(linkedinAccounts).set({ paused: true, pausedUntil: new Date(NOW.getTime() - 1000) }).where(eq(linkedinAccounts.id, account.id));
    const start = plannedStart(account.id, campaign.id, "2026-12-10", { start: "00:00", end: "23:59" });
    const later = new Date(Math.max(start.getTime(), NOW.getTime()) + 60_000);
    await tick({ now: () => later, rng: seededRng(1), sleep: noSleep, simDelayFactor: 0, background: false });
    const [a] = await db.select().from(linkedinAccounts).where(eq(linkedinAccounts.id, account.id));
    expect(a.paused).toBe(false);
    const rows = await db.select().from(runs).where(eq(runs.accountId, account.id));
    expect(rows.some((r) => r.status === "fertig")).toBe(true);
  });
});
