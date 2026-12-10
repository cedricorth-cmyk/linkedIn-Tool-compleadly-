import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { firstTime, handleAccountStatus, handleIncomingMessage, handleNewRelation } from "@/engine/events";
import { log } from "@/engine/log";
import { safeEqual } from "@/lib/signing";

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

/**
 * Empfängt Ereignisse von Unipile: neue Nachricht, neue Vernetzung, Kontostatus.
 * Abgesichert über den Header "Unipile-Auth" (UNIPILE_WEBHOOK_SECRET).
 */
export async function POST(req: Request) {
  const secret = process.env.UNIPILE_WEBHOOK_SECRET;
  const given = req.headers.get("unipile-auth") ?? "";
  if (!secret || !safeEqual(given, secret)) return new Response("unauthorized", { status: 401 });

  let body: Json;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return new Response("bad request", { status: 400 });
  }

  const status = (body.AccountStatus ?? null) as Json | null;
  const unipileAccountId = str(status?.account_id) ?? str(body.account_id);
  if (!unipileAccountId) return Response.json({ ok: true, ignored: "kein Konto" });
  const [account] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.unipileAccountId, unipileAccountId));
  if (!account) return Response.json({ ok: true, ignored: "unbekanntes Konto" });

  try {
    if (status) {
      const msg = str(status.message) ?? "";
      if (await firstTime(`status:${unipileAccountId}:${msg}:${new Date().toISOString().slice(0, 16)}`)) {
        await handleAccountStatus(account, msg, Math.random);
      }
      return Response.json({ ok: true });
    }

    const event = str(body.event) ?? "";
    if (event === "message_received") {
      const sender = (body.sender ?? {}) as Json;
      const info = (body.account_info ?? {}) as Json;
      const id = str(body.message_id);
      if (!id || !(await firstTime(`msg:${id}`))) return Response.json({ ok: true });
      await handleIncomingMessage(account, {
        externalId: id, chatId: str(body.chat_id), senderProviderId: str(sender.attendee_provider_id) ?? "",
        selfProviderId: str(info.user_id), text: str(body.message) ?? "", at: new Date(str(body.timestamp) ?? Date.now()),
      });
      return Response.json({ ok: true });
    }

    if (event.includes("relation")) {
      // PRÜFEN in Etappe 3: genaue Feldnamen des "new relation"-Webhooks
      const providerId = str(body.user_provider_id) ?? str(body.provider_id) ?? str(body.member_id);
      if (providerId && (await firstTime(`rel:${unipileAccountId}:${providerId}`))) {
        await handleNewRelation(account, {
          providerId, publicId: str(body.user_public_identifier) ?? str(body.public_identifier), at: new Date(),
        });
      }
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, ignored: event || "unbekannt" });
  } catch (e) {
    await log({ accountId: account.id, level: "fehler", action: "Webhook-Fehler", detail: (e as Error).message });
    return new Response("error", { status: 500 });
  }
}
