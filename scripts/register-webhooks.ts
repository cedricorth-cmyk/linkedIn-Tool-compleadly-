/**
 * Richtet die Webhooks bei Unipile ein (einmalig, Etappe 3).
 * Braucht UNIPILE_DSN, UNIPILE_API_KEY, UNIPILE_WEBHOOK_SECRET und APP_URL.
 */
import "dotenv/config";
import { registerWebhooks } from "../src/engine/unipile";

const appUrl = process.env.APP_URL;
const secret = process.env.UNIPILE_WEBHOOK_SECRET;
if (!appUrl || !secret) {
  console.error("APP_URL und UNIPILE_WEBHOOK_SECRET setzen.");
  process.exit(1);
}
registerWebhooks(appUrl, secret).then((r) => {
  console.log("Angelegt:", JSON.stringify(r, null, 2));
  process.exit(0);
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
