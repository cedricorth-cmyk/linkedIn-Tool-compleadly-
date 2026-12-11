import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { sign } from "@/lib/signing";
import { createHostedAuthLink, unipileConfigured } from "@/engine/unipile";

/** Startet "LinkedIn verbinden": Weiterleitung zur Anmeldeseite von Unipile (Hosted Auth) */
export async function GET() {
  const user = await currentUser();
  if (!user) redirect("/login");
  const { account } = await activeAccount(user.id);
  const appUrl = process.env.APP_URL;
  if (!account || !unipileConfigured() || !appUrl) redirect("/einstellungen?unipile=nicht-eingerichtet");
  const url = await createHostedAuthLink({
    state: sign(String(account.id)),
    redirectUri: `${appUrl}/api/unipile/callback`,
    reconnectAccountId: account.unipileAccountId,
  });
  redirect(url);
}
