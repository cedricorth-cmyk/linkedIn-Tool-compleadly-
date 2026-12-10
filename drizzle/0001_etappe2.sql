CREATE TYPE "public"."run_status" AS ENUM('geplant', 'laeuft', 'fertig', 'abgebrochen', 'uebersprungen');--> statement-breakpoint
CREATE TABLE "runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"campaign_id" integer NOT NULL,
	"day" text NOT NULL,
	"planned_at" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"status" "run_status" DEFAULT 'geplant' NOT NULL,
	"manual" boolean DEFAULT false NOT NULL,
	"summary" jsonb,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "blocklist" ADD COLUMN "public_id" text;--> statement-breakpoint
ALTER TABLE "blocklist" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "search_cursor" text;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "search_exhausted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "provider_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "public_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "invitation_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "chat_id" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "skip_reason" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "followed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD COLUMN "sender_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD COLUMN "live_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD COLUMN "ramp_started_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD COLUMN "self_provider_id" text;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD COLUMN "next_relation_sync_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "linkedin_accounts" ADD COLUMN "last_status_message" text;--> statement-breakpoint
ALTER TABLE "log_entries" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_account_id_linkedin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."linkedin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runs_account_idx" ON "runs" USING btree ("account_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "runs_daily_uq" ON "runs" USING btree ("account_id","campaign_id","day") WHERE manual = false;--> statement-breakpoint
CREATE INDEX "blocklist_public_idx" ON "blocklist" USING btree ("account_id","public_id");--> statement-breakpoint
CREATE INDEX "blocklist_provider_idx" ON "blocklist" USING btree ("account_id","provider_id");--> statement-breakpoint
CREATE INDEX "leads_provider_idx" ON "leads" USING btree ("account_id","provider_id");--> statement-breakpoint
CREATE INDEX "leads_public_idx" ON "leads" USING btree ("account_id","public_id");--> statement-breakpoint
CREATE INDEX "log_kind_idx" ON "log_entries" USING btree ("account_id","kind","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_once_uq" ON "messages" USING btree ("lead_id","kind") WHERE kind in ('nachricht1', 'nachricht2');--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_external_id_unique" UNIQUE("external_id");