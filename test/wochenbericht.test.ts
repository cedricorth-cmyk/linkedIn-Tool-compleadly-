import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { log } from "@/engine/log";
import { buildWeeklyReport, saveWeeklyPrefs, sendDueWeeklyReports } from "@/engine/weekly";
import { resetDb, setup } from "./helpers";

beforeEach(resetDb);

// Montag, 14.12.2026, Berlin = UTC+1
const MON_1431 = new Date("2026-12-14T13:31:00Z");
const MON_1429 = new Date("2026-12-14T13:29:00Z");

describe("Wochenbericht", () => {
  it("zählt die letzten 7 Tage und vergleicht mit der Vorwoche", async () => {
    const { user, account } = await setup();
    await db.insert(schema.logEntries).values([
      { accountId: account.id, action: "Profil besucht", kind: "besuch", createdAt: new Date("2026-12-12T10:00:00Z") },
      { accountId: account.id, action: "Profil besucht", kind: "besuch", createdAt: new Date("2026-12-13T10:00:00Z") },
      { accountId: account.id, action: "Profil besucht", kind: "besuch", createdAt: new Date("2026-12-03T10:00:00Z") },
    ]);
    const r = await buildWeeklyReport(user.id, MON_1431);
    expect(r.accounts[0].counts["Profil besucht"]).toEqual({ now: 2, before: 1 });
    expect(r.clean).toBe(true);
    expect(r.text).toContain("Profile besucht: 2 (+1 zur Vorwoche)");
  });

  it("meldet Fehler als 'bitte ansehen'", async () => {
    const { user, account } = await setup();
    await log({ accountId: account.id, level: "fehler", action: "Fehler im Lauf", detail: "x" });
    const r = await buildWeeklyReport(user.id, new Date(Date.now() + 1000));
    expect(r.clean).toBe(false);
  });

  it("schickt einmal pro Woche zur eingestellten Zeit", async () => {
    const { account } = await setup();
    await sendDueWeeklyReports(MON_1429);
    await sendDueWeeklyReports(MON_1431);
    await sendDueWeeklyReports(new Date(MON_1431.getTime() + 60_000));
    const rows = await db.select().from(schema.logEntries).where(eq(schema.logEntries.action, "Wochenbericht"));
    expect(rows).toHaveLength(1);
    expect(rows[0].accountId).toBe(account.id);
  });

  it("schickt nichts, wenn abgeschaltet", async () => {
    const { user } = await setup();
    await saveWeeklyPrefs(user.id, { on: false, weekday: 1, time: "14:30" });
    await sendDueWeeklyReports(MON_1431);
    const rows = await db.select().from(schema.logEntries).where(eq(schema.logEntries.action, "Wochenbericht"));
    expect(rows).toHaveLength(0);
  });
});
