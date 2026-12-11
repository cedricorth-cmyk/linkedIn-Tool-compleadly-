/**
 * Echtes LinkedIn über Unipile. Wird nur benutzt, wenn
 * LINKEDIN_MODE=live gesetzt ist UND das Konto in der Oberfläche freigegeben wurde.
 *
 * Doku: https://developer.unipile.com/v2.0 (Stand 12/2026). Punkte mit "PRÜFEN" sind im Unipile-Test zu prüfen.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { profileUrlFor, publicIdFromUrl, splitName } from "./profile";
import type { LinkedinPlan } from "@/db/schema";
import {
  ProviderError, type LinkedInProvider, type Profile, type Relation, type SentInvitation,
} from "./provider";

type Json = Record<string, unknown>;

/**
 * Unipile API v2 (Konto im Dashboard V2 angelegt, 11.12.2026).
 * Basis: https://api.unipile.com/v2, Schlüssel im Header X-API-KEY, Konto-ID (acc_…) im Pfad.
 */
export function unipileConfigured(): boolean {
  return !!process.env.UNIPILE_API_KEY;
}

function baseUrl(): string {
  return (process.env.UNIPILE_BASE_URL || "https://api.unipile.com").replace(/\/+$/, "");
}

async function call(method: string, path: string, opts: { query?: Record<string, string | number | boolean | undefined>; json?: Json } = {}) {
  const url = new URL(baseUrl() + "/v2" + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { "X-API-KEY": process.env.UNIPILE_API_KEY ?? "", accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.json) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  }
  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(60_000) });
  const text = await res.text();
  let data: Json = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw toProviderError(res.status, data);
  return data;
}

export function toProviderError(status: number, data: Json): ProviderError {
  const type = String(data.type ?? data.code ?? "");
  const detail = String(data.detail ?? data.title ?? data.message ?? `HTTP ${status}`);
  const msg = `Unipile ${status}: ${type || detail}`;
  const all = `${type} ${detail}`.toLowerCase();
  // "cannot_resend_yet": LinkedIn nimmt gerade keine Einladung an (Wochenlimit oder kürzlich zurückgezogen)
  if (/cannot_resend/.test(all)) return new ProviderError("invite_limit", msg);
  if (/already_invited|already_connected|already_following|already (invited|connected|following)/.test(all)) {
    return new ProviderError("already_done", msg);
  }
  if (status === 401) return new ProviderError("credentials", msg);
  if (status === 403) return new ProviderError("restricted", msg);
  // Unipile bremst die eigene API (zu viele Abfragen pro Minute): kein LinkedIn-Problem, nur kurz warten
  if (status === 429 && /api\/too_many_requests/.test(type)) return new ProviderError("busy", msg, Number(data.retry_after ?? data.retryAfterSec) || undefined);
  if (status === 429) return new ProviderError("rate_limit", msg, Number(data.retry_after) || undefined);
  if (status === 404) return new ProviderError("not_found", msg);
  if (status === 501) return new ProviderError("not_supported", msg);
  return new ProviderError("other", msg);
}

const str = (v: unknown) => (typeof v === "string" && v.length ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const list = (data: Json): Json[] => (Array.isArray(data.data) ? data.data : Array.isArray(data.entities) ? data.entities : Array.isArray(data.items) ? data.items : []) as Json[];

/** Wandelt Profil, Suchtreffer oder Profilbesucher (v2) in unser Profil-Format */
export function toProfile(u: Json): Profile {
  const sp = obj(u.specifics);
  const providerId = str(u.id) ?? str(u.member_id) ?? str(sp.member_id) ?? "";
  const publicId = str(u.public_identifier) ?? publicIdFromUrl(str(u.profile_url));
  let firstName = str(u.first_name) ?? "";
  let lastName = str(u.last_name) ?? "";
  const display = str(u.display_name) ?? str(u.name);
  if (!firstName && !lastName && display) ({ firstName, lastName } = splitName(display));
  const distance = str(u.network_distance) ?? str(sp.network_distance);
  const experience = (sp.experience ?? u.experience) as Json[] | undefined;
  return {
    providerId,
    publicId,
    firstName,
    lastName,
    headline: str(u.headline) ?? str(sp.headline) ?? str(u.description),
    profileUrl: profileUrlFor(publicId ?? providerId),
    hasPhoto: !!(str(u.public_picture_url) ?? str(u.public_picture_url_large) ?? str(u.picture_url) ?? str(u.private_picture_download_url)),
    isRelation: distance === "FIRST_DEGREE" || distance === "DISTANCE_1",
    openProfile: u.is_open_profile === true || sp.is_open_profile === true,
    companyProviderId: str(obj(obj(experience?.[0]).company).id),
    invitationPending: sp.relation_request_status === "PENDING" || obj(sp.relation_request).type === "sent",
    premium: typeof u.is_premium === "boolean" ? u.is_premium : null,
    connections: num(u.connections_count) ?? num(sp.connections_count),
    followers: num(u.follower_count) ?? num(u.followers_count) ?? num(sp.follower_count),
  };
}

function toDate(v: unknown): Date | null {
  if (typeof v === "number") return new Date(v < 1e12 ? v * 1000 : v);
  if (typeof v === "string" && v) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export class UnipileProvider implements LinkedInProvider {
  readonly live = true;
  constructor(private accountId: string, private selfProviderId: string | null) {}

  private p(path: string) {
    return `/${encodeURIComponent(this.accountId)}${path}`;
  }

  async profileViewers(limit: number): Promise<Profile[]> {
    // Ohne LinkedIn Premium liefert LinkedIn nur eingeschränkte Daten (teils ohne ID)
    const data = await call("GET", this.p("/linkedin/analytics/profile-views"), { query: { limit: Math.min(100, Math.max(1, limit)), sort_by: "DATE" } })
      .catch((e: ProviderError) => {
        if (e.code === "not_found") throw new ProviderError("not_supported", "Profilbesucher über Unipile nicht verfügbar");
        throw e;
      });
    return list(data).map(toProfile).filter((p) => p.providerId);
  }

  async search(searchUrl: string, cursor: string | null) {
    const data = await call("POST", this.p("/linkedin/search"), { query: { cursor: cursor ?? undefined }, json: { url: searchUrl } });
    const profiles = list(data).filter((i) => !i.object || String(i.object).toLowerCase().includes("people") || String(i.object).toLowerCase().includes("user"))
      .map(toProfile).filter((p) => p.providerId);
    return { profiles, cursor: str(data.next_cursor) };
  }

  async visit(id: string): Promise<Profile> {
    const data = await call("GET", this.p(`/users/${encodeURIComponent(id)}`), { query: { variant: "linkedin_classic", with_sections: "linkedin_experience_preview" } });
    // Besuch für die Person sichtbar machen (wie ein echter Profilbesuch)
    const token = str(obj(data.specifics).notify_visit_token);
    if (token) await call("POST", this.p("/users/visit-profile"), { query: { token } }).catch(() => undefined);
    return toProfile(data);
  }

  async follow(providerId: string): Promise<void> {
    await call("POST", this.p(`/users/me/follow/${encodeURIComponent(providerId)}`));
  }

  async likeLatestPost(providerId: string): Promise<boolean> {
    // PRÜFEN im Test: Pfad „List all User's Posts“ und Feldnamen (Version 2 des Tools)
    const data = await call("GET", this.p(`/users/${encodeURIComponent(providerId)}/posts`), { query: { limit: 5 } });
    const maxAge = Date.now() - 60 * 86400_000;
    const post = list(data).find((p) => {
      if (!str(p.id) || p.is_repost === true || p.reposted === true) return false;
      const at = toDate(p.created_at ?? p.date);
      return !at || at.getTime() >= maxAge;
    });
    if (!post) return false;
    await call("POST", this.p(`/posts/${encodeURIComponent(String(post.id))}/reactions`), { json: { reaction: "linkedin_like" } });
    return true;
  }

  async followCompany(companyProviderId: string): Promise<void> {
    // Laut Unipile-Support (11.12.2026): ID aus "Get a Company Profile" holen und an "Follow a User" übergeben
    const company = await call("GET", this.p(`/linkedin/company/${encodeURIComponent(companyProviderId)}`));
    const id = str(company.id) ?? (typeof company.id === "number" ? String(company.id) : null) ?? companyProviderId;
    await call("POST", this.p(`/users/me/follow/${encodeURIComponent(id)}`));
  }

  async invite(providerId: string, note?: string) {
    // PRÜFEN im Test: Feldname der Notiz in v2 (v1: "message", höchstens 300 Zeichen)
    const json: Json = { user_id: providerId };
    if (note?.trim()) json.message = note.trim().slice(0, 300);
    const data = await call("POST", this.p("/users/me/relation-requests"), { json });
    return { invitationId: String(data.id ?? "") };
  }

  async sentInvitations(): Promise<SentInvitation[]> {
    const out: SentInvitation[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const data = await call("GET", this.p("/users/me/relation-requests"), { query: { type: "sent", limit: 100, cursor: cursor ?? undefined } });
      for (const i of list(data)) {
        const user = obj(i.user);
        out.push({
          invitationId: String(i.id),
          providerId: str(user.id),
          publicId: str(user.public_identifier),
          sentAt: toDate(i.created_at),
        });
      }
      cursor = str(data.next_cursor);
      if (!cursor) break;
    }
    return out;
  }

  async cancelInvitation(invitationId: string): Promise<void> {
    await call("POST", this.p(`/users/me/relation-requests/${encodeURIComponent(invitationId)}/cancel`));
  }

  async relations(limit: number): Promise<Relation[]> {
    // Unipile v2 erlaubt nur kleine Seiten (über 25 je Seite gibt es 400), daher blättern
    const raw: Json[] = [];
    let cursor: string | null = null;
    while (raw.length < limit) {
      const data = await call("GET", this.p("/users/me/relations"), { query: { limit: Math.min(25, limit - raw.length), cursor: cursor ?? undefined } });
      const page = list(data);
      raw.push(...page);
      cursor = str(data.next_cursor);
      if (!cursor || !page.length) break;
    }
    return raw.map((r) => {
      const user = obj(r.user);
      return {
        providerId: String(user.id ?? r.id),
        publicId: str(user.public_identifier),
        connectedAt: toDate(r.created_at) ?? new Date(),
      };
    });
  }

  async hasConversation(providerId: string): Promise<boolean> {
    try {
      const data = await call("GET", this.p(`/users/${encodeURIComponent(providerId)}/chat`));
      return list(data).some((c) => c.has_history !== false);
    } catch (e) {
      if (e instanceof ProviderError && e.code === "not_found") return false;
      throw e;
    }
  }

  async repliedSince(providerId: string, chatId: string | null, since: Date): Promise<boolean> {
    if (!chatId) return false;
    const data = await call("GET", this.p(`/chats/${encodeURIComponent(chatId)}/messages`), { query: { after: since.toISOString(), limit: 25 } });
    return list(data).some((m) => {
      if (m.is_sender === true || m.is_sender === 1) return false;
      const sender = str(m.sender_id) ?? str(obj(m.sender).id);
      return !sender || sender === providerId || (!!this.selfProviderId && sender !== this.selfProviderId);
    });
  }

  async sendMessage(providerId: string, chatId: string | null, text: string) {
    if (chatId) {
      const data = await call("POST", this.p(`/chats/${encodeURIComponent(chatId)}/messages/send`), { json: { text } });
      return { chatId, messageId: firstId(data.message_id) };
    }
    const data = await call("POST", this.p("/chats/send"), { json: { text, users_ids: providerId } });
    return { chatId: String(data.chat_id ?? ""), messageId: firstId(data.message_id) };
  }

  async sendInMail(providerId: string, subject: string, text: string) {
    // Classic-InMail: braucht LinkedIn Premium. PRÜFEN im Test: Betreff wird bei Classic evtl. ignoriert
    const body = subject ? `${subject}\n\n${text}` : text;
    const data = await call("POST", this.p("/chats/send"), {
      json: { text: body, users_ids: providerId, specifics: { linkedin: { classic: { inmail: true } } } },
    });
    return { chatId: String(data.chat_id ?? ""), messageId: firstId(data.message_id) };
  }
}

function firstId(v: unknown): string {
  if (Array.isArray(v)) return String(v[0] ?? "");
  return v == null ? "" : String(v);
}

/** Link für "LinkedIn verbinden" (Hosted Auth v2). Kein Passwort läuft über unseren Server. */
export async function createHostedAuthLink(opts: { state: string; redirectUri: string; reconnectAccountId?: string | null }) {
  const expires = new Date(Date.now() + 60 * 60_000).toISOString();
  const json: Json = opts.reconnectAccountId
    ? { account_id: opts.reconnectAccountId }
    : { providers: ["linkedin"] };
  const data = await call("POST", "/auth/link", { json: { ...json, expires_on: expires, redirect_uri: opts.redirectUri, state: opts.state } });
  const url = str(data.url) ?? str(data.link) ?? str(obj(data.data).url);
  if (!url) throw new Error("Unipile hat keinen Link geliefert");
  return url;
}

/** Prüft ein Konto bei Unipile (nach Hosted Auth) */
export async function getAccount(accountId: string): Promise<Json> {
  return call("GET", `/accounts/${encodeURIComponent(accountId)}`);
}

/**
 * Eigenes Profil und LinkedIn-Abo des verbundenen Kontos.
 * Unipile liefert premium (true/false) sowie sales_navigator / recruiter (Objekt, bei Fehler mit "error").
 * PRÜFEN im Unipile-Test: genauer Pfad in v2 und Feldnamen.
 */
export async function getOwnProfile(accountId: string): Promise<{ providerId: string | null; plan: LinkedinPlan | null }> {
  const data = await call("GET", `/${encodeURIComponent(accountId)}/users/me`);
  return { providerId: str(data.provider_id) ?? str(data.id) ?? str(data.member_id), plan: planFromProfile(data) };
}

/** Abo aus dem eigenen Profil lesen. null = Antwort enthält keine Angabe (dann fragt die App nach). */
export function planFromProfile(data: Json): LinkedinPlan | null {
  const active = (v: unknown) => !!v && typeof v === "object" && !(v as Json).error;
  if (active(data.recruiter)) return "recruiter";
  if (active(data.sales_navigator)) return "sales_navigator";
  if (data.premium === true || data.is_premium === true) return "premium";
  if (data.premium === false || data.is_premium === false) return "basic";
  return null;
}

/** Webhook-Endpunkt bei Unipile anlegen (einmalig, per Skript). Antwort enthält das Signatur-Geheimnis. */
export async function registerWebhooks(appUrl: string) {
  return call("POST", "/webhooks/endpoints", {
    json: {
      url: `${appUrl}/api/webhooks/unipile`,
      description: "linkedin-tool",
      trigger_events: [
        "message.new", "relation.new",
        "account.status.disconnected", "account.status.errored", "account.status.running",
        "account.add", "account.reconnect", "account.remove", "account.locked",
      ],
    },
  });
}

/** Prüft die Signatur eines Webhooks (Header unipile-signature: t=…,v0=…, HMAC-SHA256 über "t.body") */
export function verifyWebhookSignature(header: string, rawBody: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  const v0 = parts.v0 ?? "";
  if (!t || !v0 || Math.abs(nowSec - t) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(v0);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Nur lesender Abruf für Prüf-Skripte (GET, keine Wirkung bei LinkedIn) */
export async function unipileGet(path: string, query?: Record<string, string | number | boolean | undefined>): Promise<Json> {
  return call("GET", path, { query });
}

/** Rohe POST-Abfrage, nur für Prüf-Skripte (z. B. Suche ohne Filter) */
export async function unipilePost(path: string, json: Json, query?: Record<string, string | number | boolean | undefined>): Promise<Json> {
  return call("POST", path, { json, query });
}
