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
import { isNotNull } from "drizzle-orm";
import { db, schema } from "../src/db";
import { nameKey, profileUrlFor } from "../src/engine/profile";
import { UnipileProvider, unipileConfigured, unipileGet } from "../src/engine/unipile";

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

/** Andere Person eines Chats (v2-Antwort, mehrere mögliche Feldnamen) */
function chatPartners(c: Json, self: string | null): { providerId: string | null; publicId: string | null }[] {
  const out: { providerId: string | null; publicId: string | null }[] = [];
  const direct = s(c.attendee_provider_id) ?? s((c.attendee as Json | undefined)?.provider_id) ?? s((c.attendee as Json | undefined)?.id);
  if (direct) out.push({ providerId: direct, publicId: s((c.attendee as Json | undefined)?.public_identifier) });
  for (const a of (Array.isArray(c.attendees) ? c.attendees : []) as Json[]) {
    const id = s(a.provider_id) ?? s(a.attendee_provider_id) ?? s(a.id);
    if (!id || id === self || a.is_self === true || a.is_self === 1) continue;
    out.push({ providerId: id, publicId: s(a.public_identifier) });
  }
  return out;
}

async function fromUnipile(dry: boolean, wanted: number | null) {
  if (!unipileConfigured()) throw new Error("UNIPILE_API_KEY fehlt in der .env");
  const rows = await db.select().from(schema.linkedinAccounts).where(isNotNull(schema.linkedinAccounts.unipileAccountId));
  const account = wanted ? rows.find((r) => r.id === wanted) : rows[0];
  if (!account?.unipileAccountId) throw new Error("Kein Konto mit Unipile-Verbindung");
  const acc = account.unipileAccountId;
  const p = new UnipileProvider(acc, account.selfProviderId);

  let inv = 0, invNew = 0;
  for (const i of await p.sentInvitations()) {
    const id = i.publicId ?? i.providerId;
    if (!id) continue;
    inv++;
    if (await add(account.id, { profileUrl: profileUrlFor(id), publicId: i.publicId, providerId: i.providerId }, dry)) invNew++;
  }
  console.log(`Offene Einladungen: ${inv} gefunden, ${dry ? "würden gesperrt" : `${invNew} neu gesperrt`}`);

  let chats = 0, people = 0, peopleNew = 0, cursor: string | null = null;
  const seen = new Set<string>();
  for (let page = 0; page < 50; page++) {
    const data = (await unipileGet(`/${acc}/chats`, { limit: 100, cursor: cursor ?? undefined })) as Json;
    const items = (Array.isArray(data.data) ? data.data : Array.isArray(data.items) ? data.items : []) as Json[];
    for (const c of items) {
      chats++;
      for (const who of chatPartners(c, account.selfProviderId)) {
        const id = who.publicId ?? who.providerId;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        people++;
        if (await add(account.id, { profileUrl: profileUrlFor(id), publicId: who.publicId, providerId: who.providerId }, dry)) peopleNew++;
      }
    }
    cursor = s(data.next_cursor) ?? s(data.cursor);
    if (!cursor || !items.length) break;
  }
  console.log(`Chats: ${chats} gelesen, ${people} Personen, ${dry ? "würden gesperrt" : `${peopleNew} neu gesperrt`}`);
  if (chats && !people) console.log("Hinweis: Chats ohne erkennbare Person, Feldnamen der Unipile-Antwort prüfen");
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
