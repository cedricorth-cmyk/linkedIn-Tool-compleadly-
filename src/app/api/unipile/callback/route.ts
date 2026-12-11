import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";
import { ownAccount } from "@/lib/access";
import { log } from "@/engine/log";
import { verify } from "@/lib/signing";
import { getAccount, unipileGet } from "@/engine/unipile";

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

  // Eigene LinkedIn-ID merken (für die Erkennung eigener Nachrichten)
  const me = await unipileGet(`/${encodeURIComponent(unipileId)}/users/me`).catch(() => null);
  const selfProviderId = typeof me?.id === "string" && me.id ? me.id : null;

  // Freigabe für echten Versand bleibt aus, bis der Nutzer sie selbst einschaltet
  await db.update(schema.linkedinAccounts)
    .set({ unipileAccountId: unipileId, status: "verbunden", lastStatusMessage: "", ...(selfProviderId ? { selfProviderId } : {}) })
    .where(eq(schema.linkedinAccounts.id, account.id));
  await log({ accountId: account.id, action: "LinkedIn verbunden", detail: "Versand ist noch nicht freigegeben." });
  redirect("/einstellungen?unipile=verbunden");
}
