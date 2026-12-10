import { and, eq, gte, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { DailyBudget } from "./limits";

export type LogInput = {
  accountId: number;
  action: string;
  detail?: string | null;
  level?: "info" | "warnung" | "fehler";
  campaignId?: number | null;
  leadId?: number | null;
  /** Für Tageslimits: einladung, besuch, folgen, nachricht, rueckzug */
  kind?: "einladung" | "besuch" | "folgen" | "nachricht" | "rueckzug" | "like" | "firma" | null;
  at?: Date;
};

export async function log(e: LogInput) {
  await db.insert(schema.logEntries).values({
    accountId: e.accountId, action: e.action, detail: e.detail ? e.detail.slice(0, 500) : null, level: e.level ?? "info",
    campaignId: e.campaignId ?? null, leadId: e.leadId ?? null, kind: e.kind ?? null,
    ...(e.at ? { createdAt: e.at } : {}),
  });
}

/** Heute bereits verbrauchte Aktionen (seit Mitternacht Berlin) */
export async function usedSince(accountId: number, since: Date): Promise<DailyBudget> {
  const rows = await db.select({ kind: schema.logEntries.kind, n: sql<number>`count(*)::int` })
    .from(schema.logEntries)
    .where(and(
      eq(schema.logEntries.accountId, accountId),
      gte(schema.logEntries.createdAt, since),
      inArray(schema.logEntries.kind, ["einladung", "besuch", "nachricht"]),
    ))
    .groupBy(schema.logEntries.kind);
  const get = (k: string) => rows.find((r) => r.kind === k)?.n ?? 0;
  return { invites: get("einladung"), visits: get("besuch"), messages: get("nachricht") };
}

/** Anzahl Aktionen einer Art seit einem Zeitpunkt (z. B. "like", "firma") */
export async function countKindSince(accountId: number, kind: string, since: Date): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.logEntries)
    .where(and(eq(schema.logEntries.accountId, accountId), eq(schema.logEntries.kind, kind), gte(schema.logEntries.createdAt, since)));
  return r?.n ?? 0;
}
