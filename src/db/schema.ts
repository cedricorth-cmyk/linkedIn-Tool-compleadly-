import {
  pgTable, serial, text, integer, boolean, timestamp, jsonb, uniqueIndex, index, pgEnum,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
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
};

export const linkedinAccounts = pgTable("linkedin_accounts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  status: accountStatus("status").default("test").notNull(),
  /** Wird erst in Etappe 3 gesetzt (Unipile Hosted Auth) */
  unipileAccountId: text("unipile_account_id"),
  paused: boolean("paused").default(false).notNull(),
  pausedUntil: timestamp("paused_until", { withTimezone: true }),
  pauseReason: text("pause_reason"),
  limits: jsonb("limits").$type<AccountLimits>().notNull(),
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
]);

export const messageDirection = pgEnum("message_direction", ["raus", "rein"]);
export const messageKind = pgEnum("message_kind", ["nachricht1", "nachricht2", "antwort", "manuell"]);

export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  leadId: integer("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  direction: messageDirection("direction").notNull(),
  kind: messageKind("kind").notNull(),
  body: text("body").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("messages_lead_idx").on(t.leadId)]);

export const logLevel = pgEnum("log_level", ["info", "warnung", "fehler"]);

export const logEntries = pgTable("log_entries", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  campaignId: integer("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  leadId: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
  level: logLevel("level").default("info").notNull(),
  action: text("action").notNull(),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("log_account_idx").on(t.accountId, t.createdAt)]);

export const blocklist = pgTable("blocklist", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").notNull().references(() => linkedinAccounts.id, { onDelete: "cascade" }),
  profileUrl: text("profile_url").notNull(),
  name: text("name"),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex("blocklist_account_profile_uq").on(t.accountId, t.profileUrl)]);

export type Lead = typeof leads.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type LinkedinAccount = typeof linkedinAccounts.$inferSelect;
