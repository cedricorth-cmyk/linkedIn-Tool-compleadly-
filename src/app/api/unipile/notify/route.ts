import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { log } from "@/engine/log";
import { verify } from "@/lib/signing";

/** Rückmeldung von Unipile nach erfolgreicher Anmeldung (Hosted Auth) */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new Response("bad request", { status: 400 });
  }
  const id = verify(String(body.name ?? ""));
  const unipileId = typeof body.account_id === "string" ? body.account_id : null;
  if (!id || !unipileId) return new Response("unauthorized", { status: 401 });
  const accountId = Number(id);
  // Freigabe für echten Versand bleibt aus, bis der Nutzer sie selbst einschaltet
  await db.update(schema.linkedinAccounts)
    .set({ unipileAccountId: unipileId, status: "verbunden", lastStatusMessage: String(body.status ?? "") })
    .where(eq(schema.linkedinAccounts.id, accountId));
  await log({ accountId, action: "LinkedIn verbunden", detail: `Unipile-Status ${String(body.status ?? "")}. Versand ist noch nicht freigegeben.` });
  return Response.json({ ok: true });
}
