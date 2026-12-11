import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { addLead, resetDb, setup } from "./helpers";
import { createMcpToken, revokeMcpToken, verifyMcpToken, type McpContext } from "@/mcp/tokens";
import * as tools from "@/mcp/tools";
import { handleMcp } from "@/mcp/http";

async function reset() {
  await db.execute(sql`TRUNCATE mcp_calls, mcp_tokens RESTART IDENTITY CASCADE`);
  await resetDb();
}

/** Zweiter Nutzer mit eigenem Konto, eigener Kampagne und einem Lead */
async function otherTenant() {
  const [user] = await db.insert(schema.users).values({ email: "b@example.com", name: "B", passwordHash: "x" }).returning();
  const [account] = await db.insert(schema.linkedinAccounts).values({
    userId: user.id, name: "Fremd", limits: { invitesPerDay: 5, visitsPerDay: 5, messagesPerDay: 5, rampPerWeek: 0 },
  }).returning();
  const [campaign] = await db.insert(schema.campaigns).values({
    accountId: account.id, name: "Fremde Kampagne", weekdays: [1], settings: (await db.select().from(schema.campaigns).limit(1))[0].settings,
    message1: "x", message2: "y",
  }).returning();
  const lead = await addLead(account.id, campaign.id, 99, { firstName: "Geheim" });
  return { user, account, campaign, lead };
}

const ctxFor = (userId: number, scope: "lesen" | "bremsen" = "lesen", isAdmin = false): McpContext =>
  ({ userId, userName: "T", isAdmin, scope, tokenId: null, tokenName: "Test" });

async function rpc(token: string | null, method: string, params: object = {}) {
  const res = await handleMcp(new Request("http://localhost/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json", accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-11-25",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }));
  return { status: res.status, body: res.status === 200 ? await res.json() : await res.text() };
}

describe("Claude-Zugangsschlüssel", () => {
  beforeEach(reset);

  it("gültiger Schlüssel ergibt Nutzer und Stufe, nur Hash gespeichert", async () => {
    const { user } = await setup();
    const { token } = await createMcpToken(user.id, { name: "Claude", scope: "lesen", days: 90 });
    const ctx = await verifyMcpToken(token);
    expect(ctx).toMatchObject({ userId: user.id, scope: "lesen" });
    const rows = await db.select().from(schema.mcpTokens);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it("widerrufen, abgelaufen, falsch oder nach Passwortwechsel ungültig", async () => {
    const { user } = await setup();
    const a = await createMcpToken(user.id, { name: "a", scope: "lesen", days: 30 });
    const b = await createMcpToken(user.id, { name: "b", scope: "lesen", days: 30 });
    const c = await createMcpToken(user.id, { name: "c", scope: "lesen", days: 30 });
    await revokeMcpToken(user.id, a.row.id);
    expect(await verifyMcpToken(a.token)).toBeNull();
    expect(await verifyMcpToken(b.token, new Date(Date.now() + 31 * 86400_000))).toBeNull();
    expect(await verifyMcpToken("lio_falsch")).toBeNull();
    expect(await verifyMcpToken(null)).toBeNull();
    await db.update(schema.users).set({ sessionVersion: 1 }).where(eq(schema.users.id, user.id));
    expect(await verifyMcpToken(c.token)).toBeNull();
  });

  it("fremder Nutzer kann Schlüssel nicht widerrufen", async () => {
    const { user } = await setup();
    const other = await otherTenant();
    const { token, row } = await createMcpToken(user.id, { name: "a", scope: "lesen", days: 30 });
    await revokeMcpToken(other.user.id, row.id);
    expect(await verifyMcpToken(token)).not.toBeNull();
  });
});

describe("Mandantentrennung der Werkzeuge", () => {
  beforeEach(reset);

  it("jeder sieht nur seine Konten, Kampagnen und Leads, auch als Verwalter", async () => {
    const { user, account, campaign } = await setup();
    await addLead(account.id, campaign.id, 1, {});
    const other = await otherTenant();
    const ctx = ctxFor(user.id, "bremsen", true);

    const konten = await tools.kontenListe(ctx);
    expect(konten.konten.map((k) => k.id)).toEqual([account.id]);
    const k = await tools.kampagnenListe(ctx, {});
    expect(k.kampagnen.map((c) => c.id)).toEqual([campaign.id]);
    const l = await tools.leadsSuchen(ctx, {});
    expect(l.leads.map((x) => x.name)).not.toContain("Geheim Lead99");
    expect(l.gesamt).toBe(1);

    await expect(tools.kampagnenListe(ctx, { konto_id: other.account.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.kampagneDetails(ctx, { kampagne_id: other.campaign.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.leadDetails(ctx, { lead_id: other.lead.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.leadsSuchen(ctx, { kampagne_id: other.campaign.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.limitsAnzeigen(ctx, { konto_id: other.account.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.kontoPausieren(ctx, { konto_id: other.account.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.kampagneStoppen(ctx, { kampagne_id: other.campaign.id })).rejects.toThrow("Kein Zugriff");
    await expect(tools.probelauf(ctx, { kampagne_id: other.campaign.id })).rejects.toThrow("Kein Zugriff");

    const [fremd] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, other.account.id));
    expect(fremd.paused).toBe(false);
  });

  it("Antworten und Statistik nur aus eigenen Konten", async () => {
    const { user, account, campaign } = await setup();
    await addLead(account.id, campaign.id, 1, { repliedAt: new Date(), message1At: new Date() });
    const other = await otherTenant();
    await db.update(schema.leads).set({ repliedAt: new Date() }).where(eq(schema.leads.id, other.lead.id));
    const a = await tools.antwortenListe(ctxFor(user.id), {});
    expect(a.antworten).toHaveLength(1);
    const s = await tools.statistik(ctxFor(user.id), {});
    expect(s.antworten).toBe(1);
  });
});

describe("Bremsen", () => {
  beforeEach(reset);

  it("Lese-Schlüssel darf nicht pausieren", async () => {
    const { user, account } = await setup();
    await expect(tools.kontoPausieren(ctxFor(user.id, "lesen"), { konto_id: account.id })).rejects.toThrow("nur lesen");
  });

  it("Pause und Kampagnen-Stopp wirken und landen im Protokoll", async () => {
    const { user, account, campaign } = await setup();
    const ctx = ctxFor(user.id, "bremsen");
    await tools.kontoPausieren(ctx, { konto_id: account.id, stunden: 24 });
    await tools.kampagneStoppen(ctx, { kampagne_id: campaign.id });
    const [a] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.id, account.id));
    const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.id, campaign.id));
    expect(a.paused).toBe(true);
    expect(a.pausedUntil).not.toBeNull();
    expect(c.active).toBe(false);
    const logs = await db.select().from(schema.logEntries).where(eq(schema.logEntries.accountId, account.id));
    expect(logs.map((l) => l.detail).join(" ")).toContain("über Claude");
  });

  it("Not-Aus nur für Verwalter und nur mit Bestätigung", async () => {
    const { user } = await setup();
    await expect(tools.notAus(ctxFor(user.id, "bremsen", false), { bestaetigung: "NOT-AUS" })).rejects.toThrow("Verwalter");
    await expect(tools.notAus(ctxFor(user.id, "bremsen", true), { bestaetigung: "ja" })).rejects.toThrow("Bestätigung");
    await tools.notAus(ctxFor(user.id, "bremsen", true), { bestaetigung: "NOT-AUS" });
    const k = await tools.kontenListe(ctxFor(user.id));
    expect(k.notAus.aktiv).toBe(true);
  });

  it("Probelauf sendet nichts und ändert keine Leads", async () => {
    const { user, account, campaign } = await setup();
    await addLead(account.id, campaign.id, 1, { status: "vernetzt", connectedAt: new Date() });
    const before = await db.select().from(schema.leads);
    const r = await tools.probelauf(ctxFor(user.id, "bremsen"), { kampagne_id: campaign.id });
    expect(r.info).toContain("nichts wurde gesendet");
    const after = await db.select().from(schema.leads);
    expect(after).toEqual(before);
    expect(await db.select().from(schema.messages)).toHaveLength(0);
  });
});

describe("HTTP-Endpunkt /mcp", () => {
  beforeEach(reset);

  it("ohne oder mit falschem Schlüssel 401", async () => {
    await setup();
    expect((await rpc(null, "tools/list")).status).toBe(401);
    expect((await rpc("lio_falsch", "tools/list")).status).toBe(401);
  });

  it("Lese-Schlüssel sieht nur Lese-Werkzeuge, Aufrufe werden protokolliert", async () => {
    const { user } = await setup();
    const { token } = await createMcpToken(user.id, { name: "Claude", scope: "lesen", days: 30 });
    const init = await rpc(token, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.status).toBe(200);
    const list = await rpc(token, "tools/list");
    const names: string[] = list.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("kampagnen_liste");
    expect(names).not.toContain("konto_pausieren");
    expect(names).not.toContain("not_aus");
    for (const t of list.body.result.tools) expect(t.annotations.readOnlyHint).toBe(true);

    const call = await rpc(token, "tools/call", { name: "kampagnen_liste", arguments: {} });
    expect(call.body.result.isError).toBeFalsy();
    expect(JSON.parse(call.body.result.content[0].text).kampagnen).toHaveLength(1);

    const fremd = await rpc(token, "tools/call", { name: "kampagne_details", arguments: { kampagne_id: 999 } });
    expect(fremd.body.result.isError).toBe(true);

    const calls = await db.select().from(schema.mcpCalls);
    expect(calls.map((c) => [c.tool, c.ok])).toEqual([["kampagnen_liste", true], ["kampagne_details", false]]);
  });

  it("Bremsen-Schlüssel eines Verwalters sieht Pause und Not-Aus", async () => {
    const { user } = await setup();
    await db.update(schema.users).set({ isAdmin: true }).where(eq(schema.users.id, user.id));
    const { token } = await createMcpToken(user.id, { name: "Claude", scope: "bremsen", days: 30 });
    const list = await rpc(token, "tools/list");
    const names: string[] = list.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(expect.arrayContaining(["konto_pausieren", "kampagne_stoppen", "probelauf", "not_aus"]));
  });
});
