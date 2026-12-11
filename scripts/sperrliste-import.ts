/**
 * Füllt die Sperrliste vor dem Start, damit niemand aus CompLeadly-Zeiten erneut angeschrieben wird.
 *
 *   npx tsx scripts/sperrliste-import.ts unipile [--zeigen] [Konto-ID]
 *       Liest über Unipile (nur lesen): alle offenen gesendeten Einladungen und alle Personen mit Chatverlauf.
 *   npx tsx scripts/sperrliste-import.ts namen <datei.json> [--zeigen] [Konto-ID]
 *       JSON-Liste mit vollständigen Namen (z. B. in CompLeadly zurückgezogene Einladungen ohne Profil-Link).
 *
 * --zeigen: nur zählen, nichts speichern. Gibt keine Namen aus.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { eq, isNotNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { nameKey, profileUrlFor, publicIdFromUrl } from "../src/engine/profile";
import { ProviderError } from "../src/engine/provider";
import { UnipileProvider, unipileConfigured, unipileGet } from "../src/engine/unipile";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const REASON = "Bereits über CompLeadly kontaktiert";
type Json = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v.length ? v : null);

async function pickAccount(wanted: number | null) {
  const rows = await db.select().from(schema.linkedinAccounts);
  const acc = wanted ? rows.find((r) => r.id === wanted) : rows[0];
  if (!acc) throw new Error("Kein Konto im Tool gefunden");
  return acc;
}

async function add(accountId: number, e: { profileUrl: string; publicId?: string | null; providerId?: string | null; name?: string | null }, dry: boolean) {
  if (dry) return true;
  const r = await db.insert(schema.blocklist).values({ accountId, reason: REASON, ...e }).onConflictDoNothing().returning({ id: schema.blocklist.id });
  return r.length > 0;
}

/** Gesprächspartner eines 1:1-Chats (v2: LinkedIn-Chats liegen in Postfächern, Partner im Feld user) */
function chatPartner(c: Json): { providerId: string | null; publicId: string | null } | null {
  if (c.is_group === true) return null;
  const u = (c.user ?? {}) as Json;
  const providerId = s(u.id);
  const publicId = publicIdFromUrl(s(u.profile_url));
  return providerId || publicId ? { providerId, publicId } : null;
}

const INBOXES = ["CLASSIC_PRIMARY", "CLASSIC_ARCHIVED", "CLASSIC_INMAIL", "CLASSIC_SPAM", "CLASSIC_STARRED", "CLASSIC_JOBS"];

async function fromUnipile(dry: boolean, wanted: number | null) {
  if (!unipileConfigured()) throw new Error("UNIPILE_API_KEY fehlt in der .env");
  const rows = await db.select().from(schema.linkedinAccounts).where(isNotNull(schema.linkedinAccounts.unipileAccountId));
  const account = wanted ? rows.find((r) => r.id === wanted) : rows[0];
  if (!account?.unipileAccountId) throw new Error("Kein Konto mit Unipile-Verbindung");
  const acc = account.unipileAccountId;
  const p = new UnipileProvider(acc, account.selfProviderId);
  if (!account.selfProviderId && !dry) {
    const me = (await unipileGet(`/${acc}/users/me`)) as Json;
    const self = s(me.id) ?? s(me.provider_id);
    if (self) await db.update(schema.linkedinAccounts).set({ selfProviderId: self }).where(eq(schema.linkedinAccounts.id, account.id));
    console.log(`Eigene LinkedIn-ID: ${self ? "gespeichert" : "nicht gefunden"}`);
  }

  let inv = 0, invNew = 0;
  for (const i of await p.sentInvitations()) {
    const id = i.publicId ?? i.providerId;
    if (!id) continue;
    inv++;
    if (await add(account.id, { profileUrl: profileUrlFor(id), publicId: i.publicId, providerId: i.providerId }, dry)) invNew++;
  }
  console.log(`Offene Einladungen: ${inv} gefunden, ${dry ? "würden gesperrt" : `${invNew} neu gesperrt`}`);

  let chats = 0, people = 0, peopleNew = 0;
  const seen = new Set<string>();
  for (const inbox of INBOXES) {
    let cursor: string | null = null;
    for (let page = 0; page < 100; page++) {
      let data: Json | null = null;
      for (let attempt = 0; attempt < 4 && !data; attempt++) {
        try {
          data = (await unipileGet(`/${acc}/inboxes/${inbox}/chats`, { limit: 25, cursor: cursor ?? undefined })) as Json;
        } catch (e) {
          if (e instanceof ProviderError && e.code === "rate_limit" && attempt < 3) {
            const wait = Math.max(e.retryAfterSec ?? 0, 60);
            console.log(`Postfach ${inbox}: Unipile bremst, warte ${wait} s`);
            await sleep(wait * 1000);
            continue;
          }
          console.log(`Postfach ${inbox}: ${(e as Error).message}`);
          break;
        }
      }
      if (!data) break;
      const items = (Array.isArray(data.data) ? data.data : []) as Json[];
      for (const c of items) {
        chats++;
        const who = chatPartner(c);
        const id = who && (who.publicId ?? who.providerId);
        if (!who || !id || seen.has(id)) continue;
        seen.add(id);
        people++;
        if (await add(account.id, { profileUrl: profileUrlFor(id), publicId: who.publicId, providerId: who.providerId }, dry)) peopleNew++;
      }
      cursor = s(data.next_cursor);
      if (!cursor || !items.length) break;
      await sleep(3000 + Math.random() * 2000);
    }
  }
  console.log(`Chats: ${chats} gelesen, ${people} Personen, ${dry ? "würden gesperrt" : `${peopleNew} neu gesperrt`}`);
}

async function fromNames(file: string, dry: boolean, wanted: number | null) {
  const account = await pickAccount(wanted);
  const names = JSON.parse(readFileSync(file, "utf8")) as string[];
  let ok = 0, skipped = 0, added = 0;
  for (const n of names) {
    const key = nameKey(n);
    if (!key) { skipped++; continue; }
    ok++;
    if (await add(account.id, { profileUrl: key, name: n }, dry)) added++;
  }
  console.log(`Namen: ${names.length}, verwendbar ${ok}, ohne vollen Nachnamen ${skipped}, ${dry ? "würden gesperrt" : `${added} neu gesperrt`}`);
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes("--zeigen");
  const rest = args.filter((a) => a !== "--zeigen");
  const mode = rest[0];
  if (mode === "unipile") await fromUnipile(dry, Number(rest[1]) || null);
  else if (mode === "namen" && rest[1]) await fromNames(rest[1], dry, Number(rest[2]) || null);
  else throw new Error("Aufruf: sperrliste-import.ts unipile|namen <datei> [--zeigen] [Konto-ID]");
  process.exit(0);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
