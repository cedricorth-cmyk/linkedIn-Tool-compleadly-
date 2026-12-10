import { sql } from "drizzle-orm";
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
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const accountStatus = pgEnum("account_status", ["test", "verbunden", "getrennt", "eingeschraenkt"]);

export type AccountLimits = {
  /** Tageslimit Einladungen (alle Kampagnen zusammen) */
  invitesPerDay: number;
  /** Tageslimit Profilbesuche */
  visitsPerDay: number;
  /** Tageslimit Nachrichten */
  messagesPerDay: number;
  /** Um wie viel die Limits pro Woche steigen dürfen */
  rampPerWeek: number;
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
  lastStatusMessage: text("last_status_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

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
};

export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Wochentage 0 = Sonntag … 6 = Samstag */
  weekdays: integer("weekdays").array().notNull(),
  active: boolean("active").default(true).notNull(),
  /** LinkedIn-Such-URL der Zielgruppe (normale Suche) */
  searchUrl: text("search_url"),
  settings: jsonb("settings").$type<CampaignSettings>().notNull(),
  /** Stand in der Suchliste (Seite) */
  searchCursor: text("search_cursor"),
  searchExhaustedAt: timestamp("search_exhausted_at", { withTimezone: true }),
  message1: text("message1").notNull(),
  message2: text("message2").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const leadStatus = pgEnum("lead_status", [
  "neu", "besucht", "eingeladen", "zurueckgezogen", "vernetzt",
  "nachricht1", "nachricht2", "geantwortet", "gesperrt",
]);

export const leadSource = pgEnum("lead_source", ["zielgruppe", "profilbesucher", "compleadly_import"]);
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
  followedAt: timestamp("followed_at", { withTimezone: true }),
  hasPhoto: boolean("has_photo").default(true).notNull(),
  source: leadSource("source").default("zielgruppe").notNull(),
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
export const messageKind = pgEnum("message_kind", ["nachricht1", "nachricht2", "antwort", "manuell"]);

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
  uniqueIndex("messages_once_uq").on(t.leadId, t.kind).where(sql`kind in ('nachricht1', 'nachricht2')`),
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

export const runStatus = pgEnum("run_status", ["geplant", "laeuft", "fertig", "abgebrochen", "uebersprungen"]);

export type RunSummary = Record<string, number | string>;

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
  summary: jsonb("summary").$type<RunSummary>(),
  error: text("error"),
}, (t) => [
  index("runs_account_idx").on(t.accountId, t.day),
  uniqueIndex("runs_daily_uq").on(t.accountId, t.campaignId, t.day).where(sql`manual = false`),
]);

/** Bereits verarbeitete Webhook-Ereignisse (Unipile wiederholt bei Fehlern) */
export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  receivedAt: timestamp("received_at", { withTimezone: true }).defaultNow().notNull(),
});

export type Lead = typeof leads.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type LinkedinAccount = typeof linkedinAccounts.$inferSelect;
export type Run = typeof runs.$inferSelect;
