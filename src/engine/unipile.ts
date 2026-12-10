/**
 * Echtes LinkedIn über Unipile. Wird nur benutzt, wenn
 * LINKEDIN_MODE=live gesetzt ist UND das Konto in der Oberfläche freigegeben wurde.
 *
 * Doku: https://developer.unipile.com (Stand 12/2026). Punkte mit "PRÜFEN" sind in Etappe 3 zu testen.
 */
import { profileUrlFor, publicIdFromUrl, splitName } from "./profile";
import {
  ProviderError, type LinkedInProvider, type Profile, type Relation, type SentInvitation,
} from "./provider";

type Json = Record<string, unknown>;

export function unipileConfigured(): boolean {
  return !!(process.env.UNIPILE_DSN && process.env.UNIPILE_API_KEY);
}

function baseUrl(): string {
  const dsn = process.env.UNIPILE_DSN ?? "";
  return dsn.startsWith("http") ? dsn.replace(/\/+$/, "") : `https://${dsn}`;
}

async function call(method: string, path: string, opts: { query?: Record<string, string | number | boolean | undefined>; json?: Json; form?: FormData } = {}) {
  const url = new URL(baseUrl() + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { "X-API-KEY": process.env.UNIPILE_API_KEY ?? "", accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.json) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    body = opts.form;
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

function toProviderError(status: number, data: Json): ProviderError {
  const type = String(data.type ?? "");
  const detail = String(data.detail ?? data.title ?? `HTTP ${status}`);
  const msg = `Unipile ${status}: ${type || detail}`;
  if (type.includes("already_invited") || type.includes("cannot_resend") || type.includes("already_connected")) {
    return new ProviderError("already_done", msg);
  }
  if (status === 401) return new ProviderError("credentials", msg);
  if (status === 403) return new ProviderError("restricted", msg);
  if (status === 429) return new ProviderError("rate_limit", msg, Number(data.retry_after) || undefined);
  if (status === 404) return new ProviderError("not_found", msg);
  if (status === 501) return new ProviderError("not_supported", msg);
  return new ProviderError("other", msg);
}

const str = (v: unknown) => (typeof v === "string" && v.length ? v : null);

function toProfile(u: Json): Profile {
  const providerId = str(u.provider_id) ?? str(u.id) ?? str(u.member_id) ?? "";
  const publicId = str(u.public_identifier) ?? publicIdFromUrl(str(u.public_profile_url) ?? str(u.profile_url));
  let firstName = str(u.first_name) ?? "";
  let lastName = str(u.last_name) ?? "";
  if (!firstName && !lastName && str(u.name)) ({ firstName, lastName } = splitName(String(u.name)));
  const invitation = u.invitation as Json | undefined;
  return {
    providerId,
    publicId,
    firstName,
    lastName,
    headline: str(u.headline),
    profileUrl: profileUrlFor(publicId ?? providerId),
    hasPhoto: !!(str(u.profile_picture_url) ?? str(u.profile_picture_url_large)),
    isRelation: u.is_relationship === true || u.network_distance === "FIRST_DEGREE" || u.network_distance === "DISTANCE_1",
    // PRÜFEN im Test: Feldname der Firmen-ID in der Berufserfahrung
    // PRÜFEN im Test: Feldname für „Offenes Profil“
    openProfile: u.is_open_profile === true || u.open_profile === true,
    companyProviderId: str(((u.work_experience as Json[] | undefined)?.[0] ?? {}).company_id) ?? null,
    invitationPending: (invitation?.type === "SENT" && invitation?.status === "PENDING") || u.pending_invitation === true,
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

  async profileViewers(limit: number): Promise<Profile[]> {
    // PRÜFEN: v2-Endpunkt laut Unipile-Blog; ohne LinkedIn Premium nur eingeschränkte Daten
    const data = await call("GET", `/api/v2/${this.accountId}/linkedin/analytics/profile-views`, { query: { limit, sort_by: "DATE" } })
      .catch((e: ProviderError) => {
        if (e.code === "not_found") throw new ProviderError("not_supported", "Profilbesucher über Unipile nicht verfügbar");
        throw e;
      });
    const items = (data.items ?? data.data ?? []) as Json[];
    return items.map((i) => toProfile((i.viewer ?? i.profile ?? i) as Json)).filter((p) => p.providerId);
  }

  async search(searchUrl: string, cursor: string | null) {
    const data = await call("POST", "/api/v1/linkedin/search", {
      query: { account_id: this.accountId, cursor: cursor ?? undefined },
      json: cursor ? { cursor } : { url: searchUrl },
    });
    const profiles = ((data.items ?? []) as Json[]).filter((i) => !i.type || i.type === "PEOPLE").map(toProfile).filter((p) => p.providerId);
    return { profiles, cursor: str(data.cursor) };
  }

  async visit(id: string): Promise<Profile> {
    // notify=true: Die Person sieht den Besuch (wie ein echter Profilbesuch)
    const data = await call("GET", `/api/v1/users/${encodeURIComponent(id)}`, { query: { account_id: this.accountId, notify: true } });
    return toProfile(data);
  }

  async follow(): Promise<void> {
    // PRÜFEN: Unipile dokumentiert keinen eigenen Endpunkt zum Folgen (12/2026)
    throw new ProviderError("not_supported", "Folgen ist über Unipile nicht verfügbar");
  }

  async likeLatestPost(providerId: string): Promise<boolean> {
    const data = await call("GET", `/api/v1/users/${encodeURIComponent(providerId)}/posts`, { query: { account_id: this.accountId, limit: 5 } });
    const maxAge = Date.now() - 60 * 86400_000;
    const post = ((data.items ?? []) as Json[]).find((p) => {
      if (!str(p.social_id) || p.is_repost === true || p.reposted === true) return false;
      const at = toDate(p.parsed_datetime ?? p.date);
      return !at || at.getTime() >= maxAge;
    });
    if (!post) return false;
    await call("POST", "/api/v1/posts/reaction", { json: { account_id: this.accountId, post_id: String(post.social_id), reaction_type: "like" } });
    return true;
  }

  async followCompany(): Promise<void> {
    // Unipile bietet (12/2026) keinen Endpunkt zum Folgen einer Unternehmensseite
    throw new ProviderError("not_supported", "Unternehmensseiten folgen ist über Unipile nicht verfügbar");
  }

  async invite(providerId: string) {
    const data = await call("POST", "/api/v1/users/invite", { json: { account_id: this.accountId, provider_id: providerId } });
    return { invitationId: String(data.invitation_id ?? "") };
  }

  async sentInvitations(): Promise<SentInvitation[]> {
    const out: SentInvitation[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const data = await call("GET", "/api/v1/users/invite/sent", { query: { account_id: this.accountId, limit: 100, cursor: cursor ?? undefined } });
      for (const i of (data.items ?? []) as Json[]) {
        out.push({
          invitationId: String(i.id),
          providerId: str(i.invited_user_id),
          publicId: str(i.invited_user_public_id),
          sentAt: toDate(i.parsed_datetime) ?? toDate(i.date),
        });
      }
      cursor = str(data.cursor);
      if (!cursor) break;
    }
    return out;
  }

  async cancelInvitation(invitationId: string): Promise<void> {
    await call("DELETE", `/api/v1/users/invite/sent/${encodeURIComponent(invitationId)}`, { query: { account_id: this.accountId } });
  }

  async relations(limit: number): Promise<Relation[]> {
    const data = await call("GET", "/api/v1/users/relations", { query: { account_id: this.accountId, limit } });
    return ((data.items ?? []) as Json[]).map((r) => ({
      providerId: String(r.member_id),
      publicId: str(r.public_identifier),
      connectedAt: toDate(r.created_at) ?? new Date(),
    }));
  }

  async hasConversation(providerId: string): Promise<boolean> {
    try {
      const data = await call("GET", `/api/v1/chat_attendees/${encodeURIComponent(providerId)}/chats`, { query: { account_id: this.accountId, limit: 1 } });
      return ((data.items ?? []) as Json[]).length > 0;
    } catch (e) {
      if (e instanceof ProviderError && e.code === "not_found") return false;
      throw e;
    }
  }

  async repliedSince(providerId: string, chatId: string | null, since: Date): Promise<boolean> {
    if (!chatId) return false;
    const data = await call("GET", `/api/v1/chats/${encodeURIComponent(chatId)}/messages`, { query: { after: since.toISOString(), limit: 50 } });
    return ((data.items ?? []) as Json[]).some((m) => {
      if (m.is_sender === 1 || m.is_sender === true) return false;
      const sender = str(m.sender_id) ?? str(m.sender_attendee_id);
      return !sender || sender === providerId || (!!this.selfProviderId && sender !== this.selfProviderId);
    });
  }

  async sendMessage(providerId: string, chatId: string | null, text: string) {
    const form = new FormData();
    form.set("text", text);
    if (chatId) {
      const data = await call("POST", `/api/v1/chats/${encodeURIComponent(chatId)}/messages`, { form });
      return { chatId, messageId: String(data.message_id ?? "") };
    }
    form.set("account_id", this.accountId);
    form.append("attendees_ids", providerId);
    const data = await call("POST", "/api/v1/chats", { form });
    return { chatId: String(data.chat_id ?? ""), messageId: String(data.message_id ?? "") };
  }

  async sendInMail(providerId: string, subject: string, text: string) {
    // Laut Unipile-Doku: neuer Chat mit linkedin[inmail]=true; braucht LinkedIn Premium
    const form = new FormData();
    form.set("account_id", this.accountId);
    form.append("attendees_ids", providerId);
    form.set("text", text);
    if (subject) form.set("subject", subject); // PRÜFEN im Test: Betreff-Feld
    form.set("linkedin[api]", "classic");
    form.set("linkedin[inmail]", "true");
    const data = await call("POST", "/api/v1/chats", { form });
    return { chatId: String(data.chat_id ?? ""), messageId: String(data.message_id ?? "") };
  }
}

/** Link für "LinkedIn verbinden" (Hosted Auth). Kein Passwort läuft über unseren Server. */
export async function createHostedAuthLink(opts: { name: string; notifyUrl: string; successUrl: string; reconnectAccountId?: string | null }) {
  const expires = new Date(Date.now() + 60 * 60_000).toISOString();
  const json: Json = opts.reconnectAccountId
    ? { type: "reconnect", reconnect_account: opts.reconnectAccountId }
    : { type: "create", providers: ["LINKEDIN"] };
  const data = await call("POST", "/api/v1/hosted/accounts/link", {
    json: { ...json, api_url: baseUrl(), expiresOn: expires, name: opts.name, notify_url: opts.notifyUrl, success_redirect_url: opts.successUrl },
  });
  const url = str(data.url);
  if (!url) throw new Error("Unipile hat keinen Link geliefert");
  return url;
}

/** Webhooks bei Unipile anlegen (einmalig, per Skript) */
export async function registerWebhooks(appUrl: string, secret: string) {
  const headers = [
    { key: "Content-Type", value: "application/json" },
    { key: "Unipile-Auth", value: secret },
  ];
  const results = [];
  for (const source of ["messaging", "users", "account_status"]) {
    results.push(await call("POST", "/api/v1/webhooks", {
      json: { request_url: `${appUrl}/api/webhooks/unipile`, source, headers, name: `outreach-${source}` },
    }));
  }
  return results;
}
