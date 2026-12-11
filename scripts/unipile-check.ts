/**
 * Nur-Lese-Test der Unipile-Verbindung (sendet nichts, besucht niemanden, folgt niemandem).
 * Aufruf auf dem Server: docker compose exec worker npx tsx scripts/unipile-check.ts [Konto-ID im Tool]
 * Gibt nur Zähler und Statuswerte aus, keine Schlüssel.
 */
import "dotenv/config";
import { expandSearchUrls } from "../src/lib/search-url";
import { eq, isNotNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { UnipileProvider, getAccount, unipileConfigured, unipileGet, unipilePost } from "../src/engine/unipile";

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
  await step("Chats (Postfach CLASSIC_PRIMARY)", async () => {
    const data = await unipileGet(`/${acc}/inboxes/CLASSIC_PRIMARY/chats`, { limit: 5 });
    const items = (Array.isArray(data.data) ? data.data : []) as Record<string, unknown>[];
    const first = items.find((c) => c.is_group !== true);
    const user = (first?.user ?? {}) as Record<string, unknown>;
    let extra = "";
    if (first && typeof user.id === "string") {
      const has = await p.hasConversation(user.id).then(String, (e) => `Fehler ${(e as Error).message}`);
      const msgs = await unipileGet(`/${acc}/chats/${encodeURIComponent(String(first.id))}/messages`, { limit: 1 })
        .then((m) => `${Array.isArray(m.data) ? m.data.length : "?"} gelesen`, (e) => `Fehler ${(e as Error).message}`);
      extra = `; Verlauf-Prüfung je Person: ${has}; Nachrichten eines Chats: ${msgs}`;
    }
    return `${items.length} gelesen${extra}`;
  });
  const camps = await db.select().from(schema.campaigns).where(eq(schema.campaigns.accountId, account.id));
  for (const c of camps) {
    for (const url of expandSearchUrls(c.searchUrls ?? [])) {
      await new Promise((r) => setTimeout(r, 8000));
      await step(`Suche „${c.name}“ (erste Seite)`, async () => {
        const r = await p.search(url, null);
        const raw = await unipilePost(`/${acc}/linkedin/search`, { url });
        const items = (Array.isArray(raw.data) ? raw.data : Array.isArray(raw.items) ? raw.items : []) as Record<string, unknown>[];
        const types = [...new Set(items.map((i) => String(i.object ?? i.type ?? "?")))].join("/");
        const rawInfo = `roh ${items.length} (${types || "–"}), Schlüssel: ${Object.keys(raw).join(",")}${raw.paging ? `, gesamt ${JSON.stringify((raw.paging as Record<string, unknown>).total_count ?? "")}` : ""}`;
        return `${r.profiles.length} Treffer, ohne Foto ${r.profiles.filter((x) => !x.hasPhoto).length}, 1. Grad ${r.profiles.filter((x) => x.isRelation).length}, URL-Länge ${url.length}; ${rawInfo}`;
      });
    }
  }
  process.exit(0);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
