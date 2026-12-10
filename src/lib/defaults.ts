import type { AccountLimits, CampaignSettings } from "@/db/schema";

/** Start deutlich unter den heutigen CompLeadly-Werten, dann langsam steigern. */
export const DEFAULT_ACCOUNT_LIMITS: AccountLimits = {
  invitesPerDay: 6,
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

export const TEMPLATES = {
  maschinenbau: {
    name: "Maschinenbau",
    weekdays: [1, 3, 5, 0],
    message1: `Hallo {{anrede}},

danke für die Vernetzung. Mich beschäftigt gerade, wie Maschinenbauer ihre Auftragsbasis für 2027 aufstellen. Setzen Sie eher auf Bestandskunden oder auf neue Märkte?

Viele Grüße
{{absender}}`,
    message2: `Hallo {{anrede}},

eine Zahl zum Thema Marktzugang: Bei rund 9 von 10 B2B-Käufen stand der spätere Anbieter schon zu Beginn auf der Auswahlliste (6sense, 2026). Wie Sie Einkäufer schon vor der Anfrage erreichen, habe ich in einem Leitfaden zusammengefasst. Soll ich Ihnen den Leitfaden schicken? Ein „Ja“ genügt.

Viele Grüße
{{absender}}`,
  },
  grosshandel: {
    name: "Großhandel",
    weekdays: [2, 4, 6],
    message1: `Hallo {{anrede}},

danke für die Vernetzung. Mich beschäftigt gerade, wie sich der Großhandel für 2027 aufstellt. Wo sehen Sie bei sich den größeren Hebel: neue Kundengruppen oder schnellere Abläufe?

Viele Grüße
{{absender}}`,
    message2: `Hallo {{anrede}},

zur Einordnung: Im Großhandel laufen noch gut 56 % der Verkäufe nicht digital (IW-Studie für den BGA, 2026). Wer seine Abläufe jetzt darauf ausrichtet, verschafft sich Vorsprung. Wie sich der Weg von der Anfrage zur Antwort verkürzen lässt, zeigt mein Leitfaden. Soll ich Ihnen den Leitfaden schicken? Ein „Ja“ genügt.

Viele Grüße
{{absender}}`,
  },
} as const;

/** Ausgangstexte für eine neue Kampagne (ohne feste Namen) */
export const NEW_CAMPAIGN_TEXTS = {
  message1: `Hallo {{anrede}},

danke für die Vernetzung. …

Viele Grüße
{{absender}}`,
  message2: `Hallo {{anrede}},

…

Viele Grüße
{{absender}}`,
};
