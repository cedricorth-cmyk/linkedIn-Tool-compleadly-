import { sql } from "drizzle-orm";
import type { Approval } from "@/engine/approved";
import {
  pgTable, serial, text, integer, boolean, timestamp, jsonb, uniqueIndex, index, pgEnum,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  /** Darf Nutzer und LinkedIn-Konten anlegen */
  isAdmin: boolean("is_admin").default(false).notNull(),
  /** Wird erhöht, wenn alle Anmeldungen ungültig werden sollen (z. B. nach Passwortwechsel) */
  sessionVersion: integer("session_version").default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const accountStatus = pgEnum("account_status", ["test", "verbunden", "getrennt", "eingeschraenkt"]);

export type LinkedinPlan = "basic" | "premium" | "sales_navigator" | "recruiter";

export type LimitProfile = "test" | "neu" | "eingespielt" | "eigen";

export type AccountLimits = {
  /** Voreinstellung, aus der die Werte stammen (Anzeige; "eigen" = von Hand geändert) */
  profile?: LimitProfile;
  /** Tageslimit Einladungen (alle Kampagnen zusammen) */
  invitesPerDay: number;
  /** Tageslimit Profilbesuche */
  visitsPerDay: number;
  /** Tageslimit Nachrichten */
  messagesPerDay: number;
  /** Einladungen in den letzten 7 Tagen (rollierend). LinkedIn begrenzt pro Woche, ohne Angabe gilt 100. */
  invitesPerWeek?: number;
  /** Um wie viel die Limits pro Woche steigen dürfen */
  rampPerWeek: number;
  /** Obergrenzen, bis zu denen die Steigerung läuft (ohne Angabe: nur durch die Kampagne begrenzt) */
  invitesMax?: number;
  visitsMax?: number;
  messagesMax?: number;
  /** Einladungen zurückziehen: höchstens so viele am Tag (alle Kampagnen zusammen) */
  withdrawPerDay?: number;
  /** Zufällige Pause zwischen zwei Aktionen, in Sekunden */
  delayMinSec?: number;
  delayMaxSec?: number;
};

export const linkedinAccounts = pgTable("linkedin_accounts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Name unter den Nachrichten, Platzhalter {{absender}} */
  senderName: text("sender_name").default("").notNull(),
  status: accountStatus("status").default("test").notNull(),
  /** Wird erst in Etappe 3 gesetzt (Unipile Hosted Auth) */
  unipileAccountId: text("unipile_account_id"),
  paused: boolean("paused").default(false).notNull(),
  pausedUntil: timestamp("paused_until", { withTimezone: true }),
  pauseReason: text("pause_reason"),
  limits: jsonb("limits").$type<AccountLimits>().notNull(),
  /** Echter Versand erst nach ausdrücklicher Freigabe in der Oberfläche */
  liveEnabled: boolean("live_enabled").default(false).notNull(),
  /** Ab hier zählt die wöchentliche Steigerung der Limits */
  rampStartedAt: timestamp("ramp_started_at", { withTimezone: true }).defaultNow().notNull(),
  /** LinkedIn-ID des eigenen Profils (um eigene Nachrichten zu erkennen) */
  selfProviderId: text("self_provider_id"),
  nextRelationSyncAt: timestamp("next_relation_sync_at", { withTimezone: true }),
  /** LinkedIn-Abo: basic, premium, sales_navigator, recruiter; null = unbekannt */
  linkedinPlan: text("linkedin_plan").$type<LinkedinPlan>(),
  /** Woher das Abo bekannt ist: "erkannt" (über Unipile) oder "angegeben" (vom Nutzer) */
  linkedinPlanSource: text("linkedin_plan_source"),
  lastStatusMessage: text("last_status_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  // Ein LinkedIn-Konto darf nur an einem Konto im Tool hängen (sonst doppelte Automatik)
  uniqueIndex("linkedin_accounts_unipile_uq").on(t.unipileAccountId),
]);

export type CampaignSettings = {
  visitorInvites: { max: number };
  visitFollow: { min: number; max: number };
  invites: { min: number; max: number };
  withdraw: { max: number; olderThanDays: number };
  message1: { max: number; maxConnectionAgeDays: number };
  message2: { max: number; minDaysAfterMessage1: number };
  skipWithoutPhoto: boolean;
  /** Zeitfenster für den Lauf, Ortszeit Europe/Berlin */
  window: { start: string; end: string };
  /** Version 2: neuesten Beitrag vernetzter Kontakte liken (0 = aus) */
  likePosts?: { max: number };
  /** Version 2: Unternehmensseite der besuchten Personen folgen (0 = aus) */
  followCompany?: { max: number };
  /** InMails an offene Profile der Zielgruppe statt Einladung (0 = aus) */
  inmail?: { max: number };
  /** Erweiterte Einstellungen wie in CompLeadly (alle optional, fehlend = aus) */
  advanced?: CampaignAdvanced;
  /** Reihenfolge der Schritte je Lauf, Funktionen dürfen mehrfach vorkommen; fehlend = Standard */
  order?: string[];
  /** Tageslimit automatisch aus den Konto-Limits (wie „Vorgegeben“ in CompLeadly); fehlend = von Hand */
  auto?: Partial<Record<AutoFn, boolean>>;
  /** Quelle je Funktion (Funktionsschlüssel -> Quelle, siehe lib/lead-source.ts); fehlend = Personen dieser Kampagne */
  sources?: Record<string, string>;
};

export type AutoFn = "besuchen" | "einladen" | "nachricht1" | "nachricht2" | "zurueckziehen" | "liken" | "firmen";

export type CampaignAdvanced = {
  /** Besuchen und Folgen: auch folgen (Standard ja) */
  follow?: boolean;
  /** Überspringen beim Besuch */
  skipNonPremium?: boolean;
  minConnections?: number;
  minFollowers?: number;
  /** Profil-Überschrift muss eines dieser Wörter enthalten (leer = egal) */
  requireWords?: string[];
  /** Profil-Überschrift darf keines dieser Wörter enthalten */
  excludeWords?: string[];
  /** Vernetzen: offene Profile auslassen (die bekommen eine InMail) */
  inviteSkipOpenProfiles?: boolean;
  /** Vernetzen: Notiz zur Einladung (leer = ohne Notiz) */
  inviteNote?: string;
  /** Zurückziehen: nur Einladungen, die das Tool selbst verschickt hat */
  withdrawOnlyOwn?: boolean;
  /** Kampagnennachrichten: nicht senden, wenn die Überschrift eines dieser Wörter enthält */
  messageExcludeWords?: string[];
  /** Besuchen: nur Männer, nur Frauen oder nur Personen mit erkanntem Geschlecht (Anrede möglich) */
  gender?: "alle" | "m" | "w" | "bekannt";
  /** Zielgruppe zu Ende: nur melden oder Kampagne abschalten (und Mail) */
  onExhausted?: "melden" | "abschalten";
};

/** Zielgruppe: benannte Suchlinks, in mehreren Kampagnen nutzbar */
export const targetAudiences = pgTable("target_audiences", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  searchUrls: text("search_urls").array().default(sql`'{}'::text[]`).notNull(),
  note: text("note").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Wochentage 0 = Sonntag … 6 = Samstag */
  weekdays: integer("weekdays").array().notNull(),
  active: boolean("active").default(true).notNull(),
  /** Gewählte Zielgruppe (Reiter Zielgruppen). Ihre Suchlinks werden in searchUrls gespiegelt. */
  audienceId: integer("audience_id").references(() => targetAudiences.id, { onDelete: "set null" }),
  /** LinkedIn-Such-URLs der Zielgruppe (normale Suche), werden nacheinander abgearbeitet */
  searchUrls: text("search_urls").array().default(sql`'{}'::text[]`).notNull(),
  /** Welche Such-URL gerade dran ist */
  searchIndex: integer("search_index").default(0).notNull(),
  settings: jsonb("settings").$type<CampaignSettings>().notNull(),
  /** Stand in der Suchliste (Seite) */
  searchCursor: text("search_cursor"),
  searchExhaustedAt: timestamp("search_exhausted_at", { withTimezone: true }),
  message1: text("message1").notNull(),
  message2: text("message2").notNull(),
  /** InMail an offene Profile (braucht LinkedIn Premium) */
  inmailSubject: text("inmail_subject").default("").notNull(),
  inmailText: text("inmail_text").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const leadStatus = pgEnum("lead_status", [
  "neu", "besucht", "eingeladen", "zurueckgezogen", "vernetzt",
  "nachricht1", "nachricht2", "geantwortet", "gesperrt", "inmail",
]);

export const leadSource = pgEnum("lead_source", ["zielgruppe", "profilbesucher", "compleadly_import", "import"]);
export const gender = pgEnum("gender", ["m", "w"]);

export const leads = pgTable("leads", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  campaignId: integer("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull(),
  /** null = unsicher, dann wird nicht geraten */
  gender: gender("gender"),
  headline: text("headline"),
  company: text("company"),
  profileUrl: text("profile_url").notNull(),
  /** Interne LinkedIn-ID (ACo…), kommt von Unipile */
  providerId: text("provider_id"),
  /** Öffentlicher Profilname aus der URL (linkedin.com/in/<publicId>) */
  publicId: text("public_id"),
  invitationId: text("invitation_id"),
  chatId: text("chat_id"),
  /** Grund, warum die Automatik die Person auslässt (z. B. kein Foto) */
  skipReason: text("skip_reason"),
  /** Eigene Anrede statt der automatischen (z. B. "Herr Dr. Müller" oder "Jens"); null = automatisch */
  salutationOverride: text("salutation_override"),
  /** Notiz des Nutzers zu dieser Person */
  note: text("note").default("").notNull(),
  followedAt: timestamp("followed_at", { withTimezone: true }),
  likedAt: timestamp("liked_at", { withTimezone: true }),
  /** LinkedIn-ID der Firma (für "Unternehmensseite folgen") */
  companyProviderId: text("company_provider_id"),
  companyFollowedAt: timestamp("company_followed_at", { withTimezone: true }),
  hasPhoto: boolean("has_photo").default(true).notNull(),
  /** Offenes Profil: kostenlose InMail möglich */
  openProfile: boolean("open_profile").default(false).notNull(),
  inmailAt: timestamp("inmail_at", { withTimezone: true }),
  source: leadSource("source").default("zielgruppe").notNull(),
  /** Zielgruppe, aus deren Suche die Person stammt (für „Quelle: Zielgruppe“ je Funktion) */
  audienceId: integer("audience_id").references(() => targetAudiences.id, { onDelete: "set null" }),
  status: leadStatus("status").default("neu").notNull(),
  visitedAt: timestamp("visited_at", { withTimezone: true }),
  invitedAt: timestamp("invited_at", { withTimezone: true }),
  withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  connectedAt: timestamp("connected_at", { withTimezone: true }),
  message1At: timestamp("message1_at", { withTimezone: true }),
  message2At: timestamp("message2_at", { withTimezone: true }),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  handedToHubspotAt: timestamp("handed_to_hubspot_at", { withTimezone: true }),
  replyHandledAt: timestamp("reply_handled_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("leads_account_profile_uq").on(t.accountId, t.profileUrl),
  index("leads_status_idx").on(t.accountId, t.status),
  index("leads_provider_idx").on(t.accountId, t.providerId),
  index("leads_public_idx").on(t.accountId, t.publicId),
]);

export const messageDirection = pgEnum("message_direction", ["raus", "rein"]);
export const messageKind = pgEnum("message_kind", ["nachricht1", "nachricht2", "antwort", "manuell", "inmail"]);

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  leadId: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  direction: messageDirection("direction").notNull(),
  kind: messageKind("kind").notNull(),
  body: text("body").notNull(),
  /** ID der Nachricht bei Unipile, verhindert doppelte Einträge */
  externalId: text("external_id").unique(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("messages_lead_idx").on(t.leadId),
  // Jede Kampagnen-Nachricht geht je Person höchstens einmal raus
  // = nachricht1, nachricht2, inmail (neue Enum-Werte dürfen in derselben Migration nicht vorkommen)
  uniqueIndex("messages_once_uq").on(t.leadId, t.kind).where(sql`kind not in ('antwort', 'manuell')`),
]);

export const logLevel = pgEnum("log_level", ["info", "warnung", "fehler"]);

export const logEntries = pgTable("log_entries", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  campaignId: integer("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
  level: logLevel("level").default("info").notNull(),
  action: text("action").notNull(),
  /** Für Tageslimits: einladung, besuch, folgen, nachricht, rueckzug */
  kind: text("kind"),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("log_account_idx").on(t.accountId, t.createdAt),
  index("log_kind_idx").on(t.accountId, t.kind, t.createdAt),
]);

export const blocklist = pgTable("blocklist", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  profileUrl: text("profile_url").notNull(),
  publicId: text("public_id"),
  providerId: text("provider_id"),
  name: text("name"),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("blocklist_account_profile_uq").on(t.accountId, t.profileUrl),
  index("blocklist_public_idx").on(t.accountId, t.publicId),
  index("blocklist_provider_idx").on(t.accountId, t.providerId),
]);

export const runStatus = pgEnum("run_status", ["geplant", "laeuft", "fertig", "abgebrochen", "uebersprungen", "probelauf"]);

export type RunSummary = Record<string, number | string>;
/** Einzelne Aktion eines Laufs (für Probeläufe sichtbar) */
export type RunAction = { step: string; action: string; who: string; detail?: string };

/** Ein Lauf = eine Kampagne an einem Tag */
export const runs = pgTable("runs", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  /** Tag in Berliner Zeit, YYYY-MM-DD */
  day: text("day").notNull(),
  plannedAt: timestamp("planned_at", { withTimezone: true }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: runStatus("status").default("geplant").notNull(),
  manual: boolean("manual").default(false).notNull(),
  /** Von Hand gestartet für nur eine Funktion (Schlüssel wie in der Schrittfolge); leer = ganzer Lauf */
  onlyStep: text("only_step"),
  summary: jsonb("summary").$type<RunSummary>(),
  /** Liste der Aktionen (nur Probelauf) */
  details: jsonb("details").$type<RunAction[]>(),
  /** Probelauf: wen er bearbeiten würde. Echter Lauf "genau so": nur diese Personen. */
  approval: jsonb("approval").$type<Approval>(),
  error: text("error"),
}, (t) => [
  index("runs_account_idx").on(t.accountId, t.day),
  uniqueIndex("runs_daily_uq").on(t.accountId, t.campaignId, t.day).where(sql`manual = false`),
]);

/** Globale Einstellungen: Not-Aus, Herzschlag des Workers, Impressum, Datenschutz */
export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Links für "Passwort vergessen" (nur der Hash wird gespeichert) */
export const passwordResets = pgTable("password_resets", {
  tokenHash: text("token_hash").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
});

/** Anmeldeversuche, für die Sperre nach zu vielen Fehlversuchen */
export const loginAttempts = pgTable("login_attempts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  success: boolean("success").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("login_attempts_email_idx").on(t.email, t.createdAt)]);

/** Bereits verarbeitete Webhook-Ereignisse (Unipile wiederholt bei Fehlern) */
export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Rechtestufe eines Claude-Zugangsschlüssels, jede Stufe enthält die vorherigen: lesen < bremsen (Pause, Stopp, Not-Aus, Probelauf) < anpassen (Limits, Texte, Zeitplan; ab Stufe 2) < handeln (Fortsetzen, Senden; ab Stufe 3) */
export const mcpScope = pgEnum("mcp_scope", ["lesen", "bremsen", "anpassen", "handeln"]);

/** Zugangsschlüssel für den MCP-Server (Claude-Konnektor). Gespeichert wird nur der Hash. */
export const mcpTokens = pgTable("mcp_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  /** Erste Zeichen zur Wiedererkennung in der Liste, z. B. "lio_3fA9" */
  prefix: text("prefix").notNull(),
  scope: mcpScope("scope").default("lesen").notNull(),
  /** Stand der Anmeldungen beim Erzeugen: nach Passwortwechsel ist der Schlüssel ungültig */
  sessionVersion: integer("session_version").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("mcp_tokens_user_idx").on(t.userId)]);

/** Protokoll jedes Werkzeug-Aufrufs über Claude (ohne Nachrichteninhalte) */
export const mcpCalls = pgTable("mcp_calls", {
  id: serial("id").primaryKey(),
  tokenId: integer("token_id").references(() => mcpTokens.id, { onDelete: "set null" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tool: text("tool").notNull(),
  /** Aufruf-Parameter (nur IDs, Filter, Zahlen) */
  args: jsonb("args"),
  ok: boolean("ok").notNull(),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("mcp_calls_user_idx").on(t.userId, t.createdAt)]);

export type Lead = typeof leads.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type LinkedinAccount = typeof linkedinAccounts.$inferSelect;
export type Run = typeof runs.$inferSelect;
