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
