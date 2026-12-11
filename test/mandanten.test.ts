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
