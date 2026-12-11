import { sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { DEFAULT_CAMPAIGN_SETTINGS } from "@/lib/defaults";
import { SAMPLE_CAMPAIGNS as TEMPLATES } from "../scripts/sample-data";
import type { AccountLimits, CampaignSettings } from "@/db/schema";

export async function resetDb() {
  await db.execute(sql`TRUNCATE runs, webhook_events, app_settings, login_attempts, password_resets, messages, log_entries, blocklist, leads, campaigns, linkedin_accounts, users RESTART IDENTITY CASCADE`);
}

export async function setup(opts: { limits?: Partial<AccountLimits>; settings?: Partial<CampaignSettings>; rampStartedAt?: Date } = {}) {
  const [user] = await db.insert(schema.users).values({ email: "t@example.com", name: "T", passwordHash: "x" }).returning();
  const [account] = await db.insert(schema.linkedinAccounts).values({
    userId: user.id, name: "Test", senderName: "Max Muster",
    limits: { invitesPerDay: 6, visitsPerDay: 10, messagesPerDay: 10, rampPerWeek: 0, delayMinSec: 1, delayMaxSec: 2, ...opts.limits },
    rampStartedAt: opts.rampStartedAt ?? new Date("2026-01-01T00:00:00Z"),
  }).returning();
  const [campaign] = await db.insert(schema.campaigns).values({
    accountId: account.id, name: "Maschinenbau", weekdays: [0, 1, 2, 3, 4, 5, 6],
    searchUrls: ["https://www.linkedin.com/search/results/people/?keywords=test"],
    settings: { ...DEFAULT_CAMPAIGN_SETTINGS, window: { start: "00:00", end: "23:59" }, ...opts.settings },
    message1: TEMPLATES.maschinenbau.message1, message2: TEMPLATES.maschinenbau.message2,
  }).returning();
  return { user, account, campaign };
}

export async function addLead(accountId: number, campaignId: number, n: number, values: Partial<typeof schema.leads.$inferInsert>) {
  const [lead] = await db.insert(schema.leads).values({
    accountId, campaignId, firstName: "Jens", lastName: `Lead${n}`, gender: "m",
    profileUrl: `https://www.linkedin.com/in/lead-${n}`, publicId: `lead-${n}`, providerId: `ACoTEST${n}xxxxxxxx`,
    ...values,
  }).returning();
  return lead;
}

export const noSleep = async () => {};
