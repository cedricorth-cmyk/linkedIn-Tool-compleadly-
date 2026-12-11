CREATE TABLE "target_audiences" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"name" text NOT NULL,
	"search_urls" text[] DEFAULT '{}'::text[] NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "audience_id" integer;--> statement-breakpoint
ALTER TABLE "target_audiences" ADD CONSTRAINT "target_audiences_account_id_linkedin_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."linkedin_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_audience_id_target_audiences_id_fk" FOREIGN KEY ("audience_id") REFERENCES "public"."target_audiences"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Bisherige Suchlinks je Kampagne als benannte Zielgruppe übernehmen
INSERT INTO "target_audiences" ("account_id", "name", "search_urls", "note")
SELECT "account_id", 'Zielgruppe ' || "name", "search_urls", 'Aus Kampagne ' || "name" || ' übernommen (Kampagne #' || "id" || ')'
FROM "campaigns" WHERE cardinality("search_urls") > 0;--> statement-breakpoint
UPDATE "campaigns" c SET "audience_id" = t."id"
FROM "target_audiences" t
WHERE t."note" = 'Aus Kampagne ' || c."name" || ' übernommen (Kampagne #' || c."id" || ')';
