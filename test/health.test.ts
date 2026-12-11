import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { acceptanceWatch, checkAcceptance } from "@/engine/health";
import { executeRun, planManualRun } from "@/engine/run";
import { SimulatedProvider } from "@/engine/simulator";
import { seededRng } from "@/engine/rng";
import { isEarlyAutoPause } from "@/lib/resume";
import { addLead, resetDb, setup } from "./helpers";

beforeEach(resetDb);
const DAY = 86400_000;
const now = new Date("2026-12-10T10:00:00Z");

/** n Einladungen vor `daysAgo` Tagen, davon `accepted` angenommen */
async function invites(accountId: number, campaignId: number, start: number, n: number, accepted: number, daysAgo: number) {
  for (let i = 0; i < n; i++) {
    const invitedAt = new Date(now.getTime() - daysAgo * DAY);
    await addLead(accountId, campaignId, start + i, {
      status: i < accepted ? "vernetzt" : "eingeladen", invitedAt,
      connectedAt: i < accepted ? new Date(invitedAt.getTime() + DAY) : null,
    });
  }
}

describe("Frühwarnungen vor einer Sperrung", () => {
  it("lädt bei 200 offenen Einladungen niemanden mehr ein und warnt einmal am Tag", async () => {
    const { account, campaign } = await setup();
    await invites(account.id, campaign.id, 1000, 200, 0, 2);
    const run = async () => {
      const r = await planManualRun(account.id, campaign.id, now);
      return executeRun(r.id, { provider: new SimulatedProvider(account.id, () => now), now: () => now, sleep: async () => {}, rng: seededRng(5), delayFactor: 0 });
    };
    const res = await run();
    expect(res?.summary.eingeladen).toBe(0);
    expect(res?.summary.profilbesucherEingeladen).toBe(0);
    await run();
    const warn = await db.select().from(schema.logEntries).where(eq(schema.logEntries.action, "Zu viele offene Einladungen"));
    expect(warn).toHaveLength(1);
  });

  it("erkennt eine eingebrochene Annahmequote und halbiert die Startwerte", async () => {
    const { account, campaign } = await setup({ limits: { invitesPerDay: 10, visitsPerDay: 20, messagesPerDay: 8, rampPerWeek: 0 } });
    await invites(account.id, campaign.id, 1, 25, 10, 30); // davor 40 %
    await invites(account.id, campaign.id, 100, 25, 3, 10); // zuletzt 12 %
    const c = await checkAcceptance(account.id, now);
    expect(c.dropped).toBe(true);
    expect(await acceptanceWatch(account, now)).toBe(true);
    const [a] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    expect(a.limits).toMatchObject({ invitesPerDay: 5, visitsPerDay: 10, messagesPerDay: 4, rampPerWeek: 1 });
    // Innerhalb von 7 Tagen nicht noch einmal
    expect(await acceptanceWatch(a, new Date(now.getTime() + DAY))).toBe(false);
  });

  it("schlägt bei normaler Annahmequote oder zu wenig Daten nicht an", async () => {
    const { account, campaign } = await setup();
    await invites(account.id, campaign.id, 1, 25, 10, 30);
    await invites(account.id, campaign.id, 100, 25, 8, 10);
    expect((await checkAcceptance(account.id, now)).dropped).toBe(false);
    await resetDb();
    const s = await setup();
    await invites(s.account.id, s.campaign.id, 1, 5, 0, 10);
    expect((await checkAcceptance(s.account.id, now)).dropped).toBe(false);
  });

  it("verlangt die Checkliste nur während einer automatischen Pause", () => {
    const later = new Date(now.getTime() + DAY);
    expect(isEarlyAutoPause({ paused: true, pauseReason: "Automatisch: Test", pausedUntil: later }, now)).toBe(true);
    expect(isEarlyAutoPause({ paused: true, pauseReason: "Manuell pausiert", pausedUntil: later }, now)).toBe(false);
    expect(isEarlyAutoPause({ paused: true, pauseReason: "Automatisch: Test", pausedUntil: new Date(now.getTime() - 1) }, now)).toBe(false);
  });
});
