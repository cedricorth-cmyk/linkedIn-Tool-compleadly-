/**
 * Zugangsschlüssel für den MCP-Server (Claude-Konnektor).
 * Der Schlüssel wird nur einmal angezeigt; in der Datenbank steht nur sein SHA-256-Hash.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";

const { mcpTokens, users } = schema;

export type McpScope = "lesen" | "bremsen" | "anpassen" | "handeln";
const RANK: Record<McpScope, number> = { lesen: 0, bremsen: 1, anpassen: 2, handeln: 3 };
/** Jede Stufe enthält die vorherigen */
export const atLeast = (scope: McpScope, min: McpScope) => RANK[scope] >= RANK[min];
export type McpContext = {
  userId: number;
  userName: string;
  isAdmin: boolean;
  scope: McpScope;
  tokenId: number | null;
  tokenName: string;
};

const PREFIX = "lio_";

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Neuen Schlüssel erzeugen. Rückgabe enthält den Klartext, der nur jetzt sichtbar ist. */
export async function createMcpToken(userId: number, opts: { name: string; scope: McpScope; days: number }, now = new Date()) {
  const [u] = await db.select({ sv: users.sessionVersion }).from(users).where(eq(users.id, userId));
  if (!u) throw new Error("Nutzer fehlt");
  const token = PREFIX + randomBytes(32).toString("base64url");
  const days = Math.min(365, Math.max(1, Math.round(opts.days)));
  const [row] = await db.insert(mcpTokens).values({
    userId, name: opts.name.trim().slice(0, 60) || "Claude", tokenHash: hashToken(token), prefix: token.slice(0, 8),
    scope: opts.scope, sessionVersion: u.sv, expiresAt: new Date(now.getTime() + days * 86400_000),
  }).returning();
  return { token, row };
}

export async function revokeMcpToken(userId: number, tokenId: number) {
  await db.update(mcpTokens).set({ revokedAt: new Date() })
    .where(and(eq(mcpTokens.id, tokenId), eq(mcpTokens.userId, userId), isNull(mcpTokens.revokedAt)));
}

export async function listMcpTokens(userId: number) {
  return db.select({
    id: mcpTokens.id, name: mcpTokens.name, prefix: mcpTokens.prefix, scope: mcpTokens.scope,
    expiresAt: mcpTokens.expiresAt, lastUsedAt: mcpTokens.lastUsedAt, revokedAt: mcpTokens.revokedAt, createdAt: mcpTokens.createdAt,
  }).from(mcpTokens).where(eq(mcpTokens.userId, userId)).orderBy(desc(mcpTokens.id));
}

/** Prüft einen Schlüssel aus dem Authorization-Header. null = ungültig, abgelaufen, widerrufen oder Passwort inzwischen geändert. */
export async function verifyMcpToken(token: string | null | undefined, now = new Date()): Promise<McpContext | null> {
  if (!token || !token.startsWith(PREFIX) || token.length > 200) return null;
  const [row] = await db.select({ t: mcpTokens, u: { id: users.id, name: users.name, isAdmin: users.isAdmin, sv: users.sessionVersion } })
    .from(mcpTokens).innerJoin(users, eq(mcpTokens.userId, users.id))
    .where(eq(mcpTokens.tokenHash, hashToken(token)));
  if (!row) return null;
  const { t, u } = row;
  if (t.revokedAt || t.expiresAt <= now || t.sessionVersion !== u.sv) return null;
  // "zuletzt genutzt" höchstens einmal pro Minute schreiben
  if (!t.lastUsedAt || now.getTime() - t.lastUsedAt.getTime() > 60_000) {
    await db.update(mcpTokens).set({ lastUsedAt: now }).where(eq(mcpTokens.id, t.id));
  }
  return { userId: u.id, userName: u.name, isAdmin: u.isAdmin, scope: t.scope, tokenId: t.id, tokenName: t.name };
}

export function bearer(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  return m ? m[1] : null;
}
