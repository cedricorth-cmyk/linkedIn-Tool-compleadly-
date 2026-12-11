import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { firstTime, forgetEvent, handleAccountStatus, handleIncomingMessage, handleNewRelation } from "@/engine/events";
import { log } from "@/engine/log";
import { verifyWebhookSignature } from "@/engine/unipile";

type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v ? v : null);
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Json) : {});

/** Unipile-Kontostatus (v2) auf unsere Statuswerte abbilden */
const STATUS: Record<string, string> = {
  "account.status.running": "OK",
  "account.add": "OK",
  "account.reconnect": "RECONNECTED",
  "account.status.disconnected": "CREDENTIALS",
  "account.status.errored": "ERROR",
  "account.remove": "DELETED",
  "account.locked": "RESTRICTED",
  "account.unlocked": "OK",
};

/**
 * Empfängt Ereignisse von Unipile (API v2): neue Nachricht, neue Vernetzung, Kontostatus.
 * Abgesichert über die Signatur im Header "unipile-signature" (UNIPILE_WEBHOOK_SECRET).
 */
export async function POST(req: Request) {
  const secret = process.env.UNIPILE_WEBHOOK_SECRET;
  const raw = await req.text();
  if (!secret || !verifyWebhookSignature(req.headers.get("unipile-signature") ?? "", raw, secret)) {
    return new Response("unauthorized", { status: 401 });
  }

  let body: Json;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad request", { status: 400 });
  }

  const type = str(body.type) ?? "";
  const payload = obj(body.payload);
  const unipileAccountId = str(body.account_id) ?? str(payload.account_id);
  if (!unipileAccountId) return Response.json({ ok: true, ignored: "kein Konto" });
  const [account] = await db.select().from(schema.linkedinAccounts).where(eq(schema.linkedinAccounts.unipileAccountId, unipileAccountId));
  if (!account) return Response.json({ ok: true, ignored: "unbekanntes Konto" });

  // Ereignis-Kennung merken: Schlägt die Verarbeitung fehl, wird sie wieder freigegeben,
  // damit Unipiles Wiederholung nicht als "schon verarbeitet" verworfen wird.
  let marker: string | null = null;
  const once = async (id: string) => {
    if (!(await firstTime(id))) return false;
    marker = id;
    return true;
  };

  try {
    if (STATUS[type]) {
      const eventId = str(body.id) ?? `${unipileAccountId}:${type}:${new Date().toISOString().slice(0, 16)}`;
      if (await once(`status:${eventId}`)) await handleAccountStatus(account, STATUS[type], Math.random);
      return Response.json({ ok: true });
    }

    if (type === "message.new") {
      const id = str(payload.id);
      if (!id || payload.is_sender === true || !(await once(`msg:${id}`))) return Response.json({ ok: true });
      await handleIncomingMessage(account, {
        externalId: id, chatId: str(payload.chat_id), senderProviderId: str(payload.sender_id) ?? "",
        selfProviderId: null, text: str(payload.text) ?? "", at: new Date(str(payload.timestamp) ?? Date.now()),
      });
      return Response.json({ ok: true });
    }

    if (type === "relation.new") {
      const user = obj(payload.user);
      const providerId = str(user.id) ?? str(payload.user_id);
      if (providerId && (await once(`rel:${unipileAccountId}:${providerId}`))) {
        await handleNewRelation(account, {
          providerId, publicId: str(user.public_identifier),
          at: new Date(str(payload.created_at) ?? Date.now()),
        });
      }
      return Response.json({ ok: true });
    }
    return Response.json({ ok: true, ignored: type || "unbekannt" });
  } catch (e) {
    if (marker) await forgetEvent(marker).catch(() => {});
    await log({ accountId: account.id, level: "fehler", action: "Webhook-Fehler", detail: (e as Error).message });
    return new Response("error", { status: 500 });
  }
}
