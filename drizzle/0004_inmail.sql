ALTER TYPE "public"."lead_status" ADD VALUE 'inmail';--> statement-breakpoint
ALTER TYPE "public"."message_kind" ADD VALUE 'inmail';--> statement-breakpoint
DROP INDEX "messages_once_uq";--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "inmail_subject" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "inmail_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "open_profile" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "inmail_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "messages_once_uq" ON "messages" USING btree ("lead_id","kind") WHERE kind not in ('antwort', 'manuell');