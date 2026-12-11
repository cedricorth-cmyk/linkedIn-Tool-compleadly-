import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { autoPause } from "@/engine/events";
import { seededRng } from "@/engine/rng";
import { POST } from "@/app/api/webhooks/unipile/route";
import { resetDb, setup } from "./helpers";

beforeEach(resetDb);

describe("Mehrere Konten und Webhooks", () => {
  it("lässt dasselbe LinkedIn-Konto nur einmal verbinden", async () => {
    const { account, user } = await setup();
    await db.update(schema.linkedinAccounts).set({ unipileAccountId: "acc_1" }).where(eq(schema.linkedinAccounts.id, account.id));
    await expect(db.insert(schema.linkedinAccounts).values({
      userId: user.id, name: "Zweites", unipileAccountId: "acc_1",
      limits: { invitesPerDay: 1, visitsPerDay: 1, messagesPerDay: 1, rampPerWeek: 0 },
    })).rejects.toThrow();
  });

  it("startet die Steigerung der Limits nach einer Auto-Pause neu", async () => {
    const { account } = await setup({ limits: { rampPerWeek: 2 } });
    const now = new Date("2026-12-11T10:00:00Z");
    const until = await autoPause(account, "Test", seededRng(1), now);
    const [fresh] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(fresh.rampStartedAt.getTime()).toBe(until.getTime());
  });

  it("pausiert beim ersten Mal 48 bis 54 Std., danach 66 bis 72 Std., und halbiert die Startwerte", async () => {
    const { account } = await setup({ limits: { invitesPerDay: 12, visitsPerDay: 30, messagesPerDay: 9, rampPerWeek: 0, profile: "eingespielt" } });
    const t0 = new Date("2026-12-01T10:00:00Z");
    const u1 = await autoPause(account, "Test 1", seededRng(2), t0);
    const h1 = (u1.getTime() - t0.getTime()) / 3600_000;
    expect(h1).toBeGreaterThanOrEqual(48);
    expect(h1).toBeLessThanOrEqual(54);
    const [a1] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(a1.limits).toMatchObject({ invitesPerDay: 6, visitsPerDay: 15, messagesPerDay: 5, rampPerWeek: 1, profile: "eigen" });

    // Weitere Warnung während der Pause: keine Verlängerung, keine zweite Halbierung
    const again = await autoPause(a1, "Test 1b", seededRng(3), new Date(t0.getTime() + 3600_000));
    expect(again.getTime()).toBe(u1.getTime());
    const [a1b] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(a1b.limits.invitesPerDay).toBe(6);

    // Zweite Warnung nach der Pause: länger
    const t2 = new Date(u1.getTime() + 86400_000);
    const u2 = await autoPause(a1b, "Test 2", seededRng(4), t2);
    const h2 = (u2.getTime() - t2.getTime()) / 3600_000;
    expect(h2).toBeGreaterThanOrEqual(66);
    expect(h2).toBeLessThanOrEqual(72);
    const [a2] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(a2.limits.invitesPerDay).toBe(3);
  });

  it("lässt Testkonten bei einer Pause unverändert", async () => {
    const { recoveryLimits } = await import("@/engine/events");
    const l = { invitesPerDay: 1, visitsPerDay: 3, messagesPerDay: 1, rampPerWeek: 0, profile: "test" as const };
    expect(recoveryLimits(l)).toBe(l);
  });

  it("verarbeitet ein Kontostatus-Ereignis per Webhook genau einmal", async () => {
    process.env.UNIPILE_WEBHOOK_SECRET = "geheim-test";
    const { account } = await setup();
    await db.update(schema.linkedinAccounts).set({ unipileAccountId: "acc_w", status: "verbunden" }).where(eq(schema.linkedinAccounts.id, account.id));
    const body = JSON.stringify({ id: "evt_1", type: "account.status.errored", account_id: "acc_w" });
    const req = () => {
      const ts = Math.floor(Date.now() / 1000);
      const sig = createHmac("sha256", "geheim-test").update(`${ts}.${body}`).digest("hex");
      return new Request("http://x/api/webhooks/unipile", { method: "POST", body, headers: { "unipile-signature": `t=${ts},v0=${sig}` } });
    };
    const r1 = await POST(req());
    expect(r1.status).toBe(200);
    const [a1] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(a1.paused).toBe(true);
    const marks = await db.select().from(schema.webhookEvents);
    expect(marks.map((m) => m.id)).toContain("status:evt_1");
    const logsBefore = (await db.select().from(schema.logEntries)).length;
    expect((await POST(req())).status).toBe(200);
    expect((await db.select().from(schema.logEntries)).length).toBe(logsBefore);
  });
});

describe("Wochenlimit für Einladungen", () => {
  it("deckelt das Tagesbudget mit den Einladungen der letzten 7 Tage", async () => {
    const { capByWeek } = await import("@/engine/limits");
    expect(capByWeek(10, 100, 95)).toBe(5);
    expect(capByWeek(10, undefined, 100)).toBe(0);
    expect(capByWeek(3, 100, 0)).toBe(3);
  });

  it("lädt niemanden mehr ein, wenn das Wochenlimit erreicht ist", async () => {
    const { executeRun, planManualRun } = await import("@/engine/run");
    const { SimulatedProvider } = await import("@/engine/simulator");
    const { log } = await import("@/engine/log");
    const now = new Date("2026-12-10T10:00:00Z");
    const { account, campaign } = await setup({ limits: { invitesPerWeek: 4 } });
    for (let i = 0; i < 4; i++) {
      await log({ accountId: account.id, action: "Einladung gesendet", kind: "einladung", at: new Date(now.getTime() - (i + 2) * 86400_000) });
    }
    const r = await planManualRun(account.id, campaign.id, now);
    const res = await executeRun(r.id, { provider: new SimulatedProvider(account.id, () => now), now: () => now, sleep: async () => {}, rng: seededRng(3), delayFactor: 0 });
    expect(res?.summary.eingeladen).toBe(0);
    expect(res?.summary.profilbesucherEingeladen).toBe(0);
  });
});

describe("Einladungslimit von LinkedIn", () => {
  it("hört nach der ersten Limit-Meldung mit Einladungen auf, ohne das Konto zu pausieren", async () => {
    const { executeRun, planManualRun } = await import("@/engine/run");
    const { SimulatedProvider } = await import("@/engine/simulator");
    const { ProviderError } = await import("@/engine/provider");
    const now = new Date("2026-12-10T10:00:00Z");
    const { account, campaign } = await setup();
    let calls = 0;
    class LimitProvider extends SimulatedProvider {
      async invite(): Promise<{ invitationId: string }> {
        calls++;
        throw new ProviderError("invite_limit", "Unipile 422: errors/cannot_resend_yet");
      }
    }
    const r = await planManualRun(account.id, campaign.id, now);
    const res = await executeRun(r.id, { provider: new LimitProvider(account.id, () => now), now: () => now, sleep: async () => {}, rng: seededRng(3), delayFactor: 0 });
    expect(calls).toBe(1);
    expect(res?.status).toBe("fertig");
    const [fresh] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(fresh.paused).toBe(false);
  });
});

describe("Voreinstellungen für Limits", () => {
  it("startet neue Konten im Testprofil mit 1 Einladung, 3 Besuchen, 1 Nachricht", async () => {
    const { DEFAULT_ACCOUNT_LIMITS } = await import("@/lib/defaults");
    expect(DEFAULT_ACCOUNT_LIMITS).toMatchObject({ profile: "test", invitesPerDay: 1, visitsPerDay: 3, messagesPerDay: 1, rampPerWeek: 0, invitesPerWeek: 100 });
  });

  it("steigert ein neues Konto jede Woche um 2 bis zur Obergrenze", async () => {
    const { LIMIT_PRESETS } = await import("@/lib/defaults");
    const { todaysLimits } = await import("@/engine/limits");
    const start = new Date("2026-12-01T00:00:00Z");
    const at = (w: number) => todaysLimits(LIMIT_PRESETS.neu.limits, start, new Date(start.getTime() + (w * 7 + 1) * 86400_000));
    expect(at(0)).toMatchObject({ week: 1, invites: 6, visits: 10, messages: 10 });
    expect(at(3)).toMatchObject({ week: 4, invites: 12, visits: 16, messages: 16 });
    expect(at(20)).toMatchObject({ invites: 18, visits: 40, messages: 30 });
  });

  it("hält Testprofil und eigene Werte ohne Obergrenze stabil", async () => {
    const { LIMIT_PRESETS } = await import("@/lib/defaults");
    const { todaysLimits } = await import("@/engine/limits");
    const start = new Date("2026-01-01T00:00:00Z");
    expect(todaysLimits(LIMIT_PRESETS.test.limits, start, new Date("2026-12-01"))).toMatchObject({ invites: 1, visits: 3, messages: 1 });
    expect(todaysLimits({ invitesPerDay: 5, visitsPerDay: 5, messagesPerDay: 5, rampPerWeek: 1 }, start, new Date(start.getTime() + 14 * 86400_000 + 1000)))
      .toMatchObject({ invites: 7 });
  });

  it("zieht am Tag höchstens so viele Einladungen zurück wie eingestellt", async () => {
    const { executeRun, planManualRun } = await import("@/engine/run");
    const { SimulatedProvider } = await import("@/engine/simulator");
    const { addLead } = await import("./helpers");
    const now = new Date("2026-12-10T10:00:00Z");
    const { account, campaign } = await setup({ limits: { withdrawPerDay: 2 } });
    for (let i = 0; i < 6; i++) {
      await addLead(account.id, campaign.id, 200 + i, { status: "eingeladen", invitationId: `INVW${i}`, invitedAt: new Date(now.getTime() - 8 * 86400_000) });
    }
    const r = await planManualRun(account.id, campaign.id, now);
    const res = await executeRun(r.id, { provider: new SimulatedProvider(account.id, () => now), now: () => now, sleep: async () => {}, rng: seededRng(5), delayFactor: 0 });
    expect(res?.summary.zurueckgezogen).toBe(2);
  });
});

describe("LinkedIn-Abo", () => {
  it("erkennt das Abo aus dem eigenen Profil bei Unipile", async () => {
    const { planFromProfile } = await import("@/engine/unipile");
    expect(planFromProfile({ premium: false })).toBe("basic");
    expect(planFromProfile({ premium: true })).toBe("premium");
    expect(planFromProfile({ premium: true, sales_navigator: { contract_id: "c1" } })).toBe("sales_navigator");
    expect(planFromProfile({ premium: false, sales_navigator: { error: "DISCONNECTED" } })).toBe("basic");
    expect(planFromProfile({ recruiter: { owner_seat_id: "s" } })).toBe("recruiter");
    expect(planFromProfile({})).toBeNull();
  });

  it("erlaubt eingespielten Konten mit Abo 150 Einladungen je 7 Tage, sonst 100", async () => {
    const { presetFor } = await import("@/lib/defaults");
    expect(presetFor("eingespielt", "premium").limits.invitesPerWeek).toBe(150);
    expect(presetFor("eingespielt", "sales_navigator").limits.invitesPerWeek).toBe(150);
    expect(presetFor("eingespielt", "basic").limits.invitesPerWeek).toBe(100);
    expect(presetFor("eingespielt", null).limits.invitesPerWeek).toBe(100);
    expect(presetFor("neu", "premium").limits.invitesPerWeek).toBe(100);
  });

  it("überspringt InMails, wenn das Konto kein Premium hat", async () => {
    const { executeRun, planManualRun } = await import("@/engine/run");
    const { SimulatedProvider } = await import("@/engine/simulator");
    const { DEFAULT_CAMPAIGN_SETTINGS } = await import("@/lib/defaults");
    const now = new Date("2026-12-10T10:00:00Z");
    const { account, campaign } = await setup({ settings: { ...DEFAULT_CAMPAIGN_SETTINGS, window: { start: "00:00", end: "23:59" }, inmail: { max: 5 } } });
    await db.update(schema.linkedinAccounts).set({ linkedinPlan: "basic" }).where(eq(schema.linkedinAccounts.id, account.id));
    await db.update(schema.campaigns).set({ inmailText: "Hallo {{anrede}}", inmailSubject: "Frage" }).where(eq(schema.campaigns.id, campaign.id));
    let calls = 0;
    class P extends SimulatedProvider {
      async sendInMail(id: string) { calls++; return super.sendInMail(id); }
    }
    for (let d = 0; d < 2; d++) {
      const t = new Date(now.getTime() + d * 86400_000);
      const r = await planManualRun(account.id, campaign.id, t);
      await executeRun(r.id, { provider: new P(account.id, () => t), now: () => t, sleep: async () => {}, rng: seededRng(9), delayFactor: 0 });
    }
    expect(calls).toBe(0);
    const notes = await db.select().from(schema.logEntries);
    expect(notes.some((l) => /InMails brauchen LinkedIn Premium/.test(l.detail ?? l.action))).toBe(true);
  });
});
