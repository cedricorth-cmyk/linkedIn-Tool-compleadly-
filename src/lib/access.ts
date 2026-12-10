import "server-only";
import { cookies } from "next/headers";
import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";

const { linkedinAccounts, campaigns, leads } = schema;

export async function userAccounts(userId: number) {
  return db.select().from(linkedinAccounts).where(eq(linkedinAccounts.userId, userId)).orderBy(asc(linkedinAccounts.id));
}

/** Aktives LinkedIn-Konto des Nutzers (Auswahl per Cookie, sonst das erste). */
export async function activeAccount(userId: number) {
  const accounts = await userAccounts(userId);
  if (accounts.length === 0) return { account: null, accounts };
  const wanted = Number((await cookies()).get("account")?.value);
  const account = accounts.find((a) => a.id === wanted) ?? accounts[0];
  return { account, accounts };
}

/** Prüft, dass das Konto dem Nutzer gehört. Wirft sonst einen Fehler. */
export async function ownAccount(userId: number, accountId: number) {
  const [row] = await db.select().from(linkedinAccounts)
    .where(and(eq(linkedinAccounts.id, accountId), eq(linkedinAccounts.userId, userId)));
  if (!row) throw new Error("Kein Zugriff");
  return row;
}

export async function ownCampaign(userId: number, campaignId: number) {
  const [row] = await db.select({ campaign: campaigns }).from(campaigns)
    .innerJoin(linkedinAccounts, eq(campaigns.accountId, linkedinAccounts.id))
    .where(and(eq(campaigns.id, campaignId), eq(linkedinAccounts.userId, userId)));
  if (!row) throw new Error("Kein Zugriff");
  return row.campaign;
}

export async function ownLead(userId: number, leadId: number) {
  const [row] = await db.select({ lead: leads }).from(leads)
    .innerJoin(linkedinAccounts, eq(leads.accountId, linkedinAccounts.id))
    .where(and(eq(leads.id, leadId), eq(linkedinAccounts.userId, userId)));
  if (!row) throw new Error("Kein Zugriff");
  return row.lead;
}

export async function addLog(entry: {
  accountId: number; action: string; detail?: string; level?: "info" | "warnung" | "fehler";
  campaignId?: number | null; leadId?: number | null;
}) {
  await db.insert(schema.logEntries).values({ level: "info", ...entry });
}
