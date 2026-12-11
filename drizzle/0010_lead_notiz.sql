ALTER TABLE "leads" ADD COLUMN "salutation_override" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "note" text DEFAULT '' NOT NULL;