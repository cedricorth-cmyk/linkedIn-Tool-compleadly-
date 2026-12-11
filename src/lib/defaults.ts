import type { AccountLimits, CampaignSettings } from "@/db/schema";

/** Start deutlich unter den heutigen CompLeadly-Werten, dann langsam steigern. */
export const DEFAULT_ACCOUNT_LIMITS: AccountLimits = {
  invitesPerDay: 6,
  invitesPerWeek: 100,
  visitsPerDay: 10,
  messagesPerDay: 10,
  rampPerWeek: 2,
};

/** Werte wie heute in CompLeadly. Die Tageslimits des Kontos deckeln sie zusätzlich. */
export const DEFAULT_CAMPAIGN_SETTINGS: CampaignSettings = {
  visitorInvites: { max: 5 },
  visitFollow: { min: 15, max: 20 },
  invites: { min: 5, max: 14 },
  withdraw: { max: 15, olderThanDays: 5 },
  message1: { max: 10, maxConnectionAgeDays: 14 },
  message2: { max: 10, minDaysAfterMessage1: 7 },
  skipWithoutPhoto: true,
  window: { start: "08:30", end: "18:00" },
};

export const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"] as const;
