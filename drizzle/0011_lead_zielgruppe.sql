ALTER TABLE "leads" ADD COLUMN "audience_id" integer;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_audience_id_target_audiences_id_fk" FOREIGN KEY ("audience_id") REFERENCES "public"."target_audiences"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
UPDATE "leads" SET "audience_id" = c."audience_id" FROM "campaigns" c WHERE "leads"."campaign_id" = c."id" AND c."audience_id" IS NOT NULL AND "leads"."source" = 'zielgruppe';
