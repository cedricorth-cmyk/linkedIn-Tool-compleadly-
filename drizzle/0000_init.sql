CREATE TYPE "public"."account_status" AS ENUM('test', 'verbunden', 'getrennt', 'eingeschraenkt');--> statement-breakpoint
CREATE TYPE "public"."gender" AS ENUM('m', 'w');--> statement-breakpoint
CREATE TYPE "public"."lead_source" AS ENUM('zielgruppe', 'profilbesucher', 'compleadly_import');--> statement-breakpoint
CREATE TYPE "public"."lead_status" AS ENUM('neu', 'besucht', 'eingeladen', 'zurueckgezogen', 'vernetzt', 'nachricht1', 'nachricht2', 'geantwortet', 'gesperrt');--> statement-breakpoint
CREATE TYPE "public"."log_level" AS ENUM('info', 'warnung', 'fehler');--> statement-breakpoint
CREATE TYPE "public"."message_direction" AS ENUM('raus', 'rein');--> statement-breakpoint
CREATE TYPE "public"."message_kind" AS ENUM('nachricht1', 'nachricht2', 'antwort', 'manuell');--> statement-breakpoint
CREATE TABLE "blocklist" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"profile_url" text NOT NULL,
	"name" text,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"name" text NOT NULL,
	"weekdays" integer[] NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"search_url" text,
	"settings" jsonb NOT NULL,
	"message1" text NOT NULL,
	"message2" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"campaign_id" integer,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"gender" "gender",
	"headline" text,
	"company" text,
	"profile_url" text NOT NULL,
	"has_photo" boolean DEFAULT true NOT NULL,
	"source" "lead_source" DEFAULT 'zielgruppe' NOT NULL,
	"status" "lead_status" DEFAULT 'neu' NOT NULL,
	"visited_at" timestamp with time zone,
	"invited_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"connected_at" timestamp with time zone,
	"message1_at" timestamp with time zone,
	"message2_at" timestamp with time zone,
	"replied_at" timestamp with time zone,
	"handed_to_hubspot_at" timestamp with time zone,
	"reply_handled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "linkedin_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"name" text NOT NULL,
	"status" "account_status" DEFAULT 'test' NOT NULL,
	"unipile_account_id" text,
	"paused" boolean DEFAULT false NOT NULL,
	"paused_until" timestamp with time zone,
	"pause_reason" text,
	"limits" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "log_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"campaign_id" integer,
	"lead_id" integer,
	"level" "log_level" DEFAULT 'info' NOT NULL,
	"action" text NOT NULL,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"lead_id" integer NOT NULL,
	"direction" "message_direction" NOT NULL,
	"kind" "message_kind" NOT NULL,
	"body" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "blocklist" ADD CONSTRAINT "blocklist_account_id_linkedin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."linkedin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_account_id_linkedin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."linkedin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_account_id_linkedin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."linkedin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD CONSTRAINT "linkedin_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_account_id_linkedin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."linkedin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "log_entries" ADD CONSTRAINT "log_entries_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "blocklist_account_profile_uq" ON "blocklist" USING btree ("account_id","profile_url");--> statement-breakpoint
CREATE UNIQUE INDEX "leads_account_profile_uq" ON "leads" USING btree ("account_id","profile_url");--> statement-breakpoint
CREATE INDEX "leads_status_idx" ON "leads" USING btree ("account_id","status");--> statement-breakpoint
CREATE INDEX "log_account_idx" ON "log_entries" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "messages_lead_idx" ON "messages" USING btree ("lead_id");