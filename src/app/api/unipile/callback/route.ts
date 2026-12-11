import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";
import { ownAccount } from "@/lib/access";
import { log } from "@/engine/log";
import { verify } from "@/lib/signing";
import { getAccount } from "@/engine/unipile";

/**
 * Rückkehr von der Unipile-Anmeldeseite (Hosted Auth v2).
 * Unipile hängt account_id und state an. Wir prüfen: Signatur, Eigentümer, Konto bei Unipile.
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const q = new URL(req.url).searchParams;
  const id = verify(q.get("state") ?? "");
  const unipileId = q.get("account_id");
  if (!id || !unipileId) redirect("/einstellungen?unipile=fehler");
  const account = await ownAccount(user.id, Number(id)).catch(() => null);
  if (!account) redirect("/einstellungen?unipile=fehler");
  const remote = await getAccount(unipileId).catch(() => null);
  if (!remote) redirect("/einstellungen?unipile=fehler");

  // Dasselbe LinkedIn-Konto darf nicht zweimal im Tool verbunden sein (sonst läuft die Automatik doppelt)
  const [taken] = await db.select({ id: schema.linkedinAccounts.id }).from(schema.linkedinAccounts)
    .where(and(eq(schema.linkedinAccounts.unipileAccountId, unipileId), ne(schema.linkedinAccounts.id, account.id)));
  if (taken) {
    await log({ accountId: account.id, level: "warnung", action: "Verbindung abgelehnt", detail: "Dieses LinkedIn-Konto ist bereits mit einem anderen Konto im Tool verbunden." });
    redirect("/einstellungen?unipile=doppelt");
  }

  // Freigabe für echten Versand bleibt aus, bis der Nutzer sie selbst einschaltet
  await db.update(schema.linkedinAccounts)
    .set({ unipileAccountId: unipileId, status: "verbunden", lastStatusMessage: "" })
    .where(eq(schema.linkedinAccounts.id, account.id));
  await log({ accountId: account.id, action: "LinkedIn verbunden", detail: "Versand ist noch nicht freigegeben." });
  redirect("/einstellungen?unipile=verbunden");
}
