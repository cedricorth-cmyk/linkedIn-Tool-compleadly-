import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentUser } from "@/lib/auth";
import { ownAccount } from "@/lib/access";
import { log } from "@/engine/log";
import { verify } from "@/lib/signing";
import { getAccount, getOwnProfile } from "@/engine/unipile";
import { PLAN_LABEL } from "@/lib/defaults";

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

  // LinkedIn-Abo und eigene LinkedIn-ID gleich mit abfragen (nur lesen). Klappt das nicht, fragt die App nach.
  const me = await getOwnProfile(unipileId).catch(() => null);
  const detected = me?.plan ?? null;

  // Freigabe für echten Versand bleibt aus, bis der Nutzer sie selbst einschaltet
  await db.update(schema.linkedinAccounts)
    .set({
      unipileAccountId: unipileId, status: "verbunden", lastStatusMessage: "",
      ...(me?.providerId ? { selfProviderId: me.providerId } : {}),
      // Eine Angabe des Nutzers bleibt stehen, solange nichts erkannt wurde
      ...(detected ? { linkedinPlan: detected, linkedinPlanSource: "erkannt" } : {}),
    })
    .where(eq(schema.linkedinAccounts.id, account.id));
  await log({
    accountId: account.id, action: "LinkedIn verbunden",
    detail: `Versand ist noch nicht freigegeben. LinkedIn-Abo: ${detected ? `${PLAN_LABEL[detected]} (erkannt)` : "nicht erkannt, bitte in den Einstellungen angeben"}.`,
  });
  redirect("/einstellungen?unipile=verbunden");
}
