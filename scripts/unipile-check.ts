/**
 * Nur-Lese-Test der Unipile-Verbindung (sendet nichts, besucht niemanden, folgt niemandem).
 * Aufruf auf dem Server: docker compose exec worker npx tsx scripts/unipile-check.ts [Konto-ID im Tool]
 * Gibt nur Zähler und Statuswerte aus, keine Schlüssel.
 */
import "dotenv/config";
import { eq, isNotNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { UnipileProvider, getAccount, unipileConfigured, unipileGet } from "../src/engine/unipile";

async function step(name: string, fn: () => Promise<string>) {
  try {
    console.log(`OK    ${name}: ${await fn()}`);
  } catch (e) {
    console.log(`FEHLER ${name}: ${(e as Error).message}`);
  }
}

async function main() {
  if (!unipileConfigured()) throw new Error("UNIPILE_API_KEY fehlt in der .env");
  const wanted = Number(process.argv[2]) || null;
  const rows = await db.select().from(schema.linkedinAccounts).where(isNotNull(schema.linkedinAccounts.unipileAccountId));
  const account = wanted ? rows.find((r) => r.id === wanted) : rows[0];
  if (!account?.unipileAccountId) throw new Error("Kein Konto mit Unipile-Verbindung gefunden. Erst in der App „LinkedIn verbinden“.");
  const acc = account.unipileAccountId;
  const p = new UnipileProvider(acc, account.selfProviderId);
  console.log(`Konto im Tool: ${account.name} (Unipile ${acc})`);

  await step("Kontostatus", async () => {
    const a = await getAccount(acc);
    const src = (a.sources ?? a.status ?? a.connection_params) as unknown;
    return JSON.stringify(src ?? a.status ?? "unbekannt").slice(0, 200);
  });
  await step("Eigenes Profil", async () => {
    const me = await unipileGet(`/${acc}/users/me`);
    const premium = me.premium ?? me.is_premium ?? (me.specifics as Record<string, unknown> | undefined)?.premium;
    return `${String(me.first_name ?? "")} ${String(me.last_name ?? "")}, Premium: ${premium === undefined ? "unbekannt" : String(premium)}`;
  });
  await step("InMail-Guthaben", async () => JSON.stringify(await unipileGet(`/${acc}/linkedin/inmail-credits`)).slice(0, 200));
  await step("Profilbesucher", async () => {
    const v = await p.profileViewers(20);
    return `${v.length} mit ID, z. B. ${v.slice(0, 3).map((x) => `${x.firstName} ${x.lastName}`.trim()).join(", ") || "–"}`;
  });
  await step("Offene Einladungen", async () => {
    const inv = await p.sentInvitations();
    const oldest = inv.map((i) => i.sentAt?.getTime() ?? Date.now()).sort()[0];
    return `${inv.length}, älteste vom ${oldest ? new Date(oldest).toLocaleDateString("de-DE") : "–"}`;
  });
  await step("Neueste Vernetzungen", async () => `${(await p.relations(20)).length} abgerufen`);
  const [c] = await db.select().from(schema.campaigns).where(eq(schema.campaigns.accountId, account.id)).limit(1);
  const url = c?.searchUrls?.[0];
  if (url) await step(`Suche „${c.name}“ (erste Seite)`, async () => `${(await p.search(url, null)).profiles.length} Treffer`);
  process.exit(0);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
