import type { LinkedinAccount } from "@/db/schema";
import type { LinkedInProvider } from "./provider";
import { SimulatedProvider } from "./simulator";
import { UnipileProvider, unipileConfigured } from "./unipile";

/**
 * Echter Versand nur, wenn alle drei Bedingungen erfüllt sind:
 * 1. Server-Einstellung LINKEDIN_MODE=live
 * 2. Konto ist über Unipile verbunden
 * 3. Konto wurde in der Oberfläche für den Versand freigegeben
 * Sonst läuft alles gegen das simulierte LinkedIn.
 */
export function isLive(account: LinkedinAccount): boolean {
  return process.env.LINKEDIN_MODE === "live" && unipileConfigured()
    && !!account.unipileAccountId && account.liveEnabled && account.status !== "test";
}

export function providerFor(account: LinkedinAccount, now?: () => Date): LinkedInProvider {
  if (isLive(account)) return new UnipileProvider(account.unipileAccountId!, account.selfProviderId);
  return new SimulatedProvider(account.id, now);
}
