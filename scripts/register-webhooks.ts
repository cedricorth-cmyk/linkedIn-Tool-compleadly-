/**
 * Richtet den Webhook-Endpunkt bei Unipile ein (einmalig, Etappe 3, API v2).
 * Braucht UNIPILE_API_KEY und APP_URL. Gibt das Signatur-Geheimnis aus:
 * als UNIPILE_WEBHOOK_SECRET in die .env auf dem Server eintragen (nicht in den Chat).
 */
import "dotenv/config";
import { registerWebhooks } from "../src/engine/unipile";

const appUrl = process.env.APP_URL;
if (!appUrl || !process.env.UNIPILE_API_KEY) {
  console.error("APP_URL und UNIPILE_API_KEY setzen.");
  process.exit(1);
}
registerWebhooks(appUrl).then((r) => {
  const secret = (r.secret ?? (r.data as Record<string, unknown> | undefined)?.secret) as string | undefined;
  console.log("Webhook angelegt:", r.id ?? (r.data as Record<string, unknown> | undefined)?.id ?? "");
  if (secret) console.log(`UNIPILE_WEBHOOK_SECRET=${secret}`);
  else console.log("Kein Geheimnis in der Antwort. Im Unipile-Dashboard unter Webhooks nachsehen.");
  process.exit(0);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
