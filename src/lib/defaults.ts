import type { AccountLimits, CampaignSettings, LimitProfile, LinkedinPlan } from "@/db/schema";

/**
 * Voreinstellungen für LinkedIn-Limits (Recherche 11.12.2026, siehe Dokument „LinkedIn-Limits und Empfehlung“).
 * LinkedIn veröffentlicht keine Zahlen; Werte sind vorsichtige Erfahrungswerte.
 * - test: erster Test mit Unipile, fast nichts passiert
 * - neu: neues oder bisher nie automatisiertes Konto, 8-Wochen-Steigerung (+2 je Woche)
 * - eingespielt: mehrere Wochen ohne Warnung, Annahmequote über 25 %
 * Einladungen immer höchstens 100 je 7 Tage (ohne Premium), Rückzug höchstens 25 am Tag.
 */
export const LIMIT_PRESETS: Record<Exclude<LimitProfile, "eigen">, { label: string; hint: string; limits: AccountLimits }> = {
  test: {
    label: "Test",
    hint: "Für den ersten Test mit echtem LinkedIn: 1 Einladung, 3 Besuche, 1 Nachricht am Tag, keine Steigerung.",
    limits: {
      profile: "test", invitesPerDay: 1, invitesPerWeek: 100, visitsPerDay: 3, messagesPerDay: 1, rampPerWeek: 0,
      invitesMax: 1, visitsMax: 3, messagesMax: 1, withdrawPerDay: 5, delayMinSec: 60, delayMaxSec: 180,
    },
  },
  neu: {
    label: "Neues Konto",
    hint: "Start mit 6 Einladungen, 10 Besuchen, 10 Nachrichten am Tag, jede Woche +2, bis 18 / 40 / 30. Ab etwa Woche 6 hält das Wochenlimit von 100.",
    limits: {
      profile: "neu", invitesPerDay: 6, invitesPerWeek: 100, visitsPerDay: 10, messagesPerDay: 10, rampPerWeek: 2,
      invitesMax: 18, visitsMax: 40, messagesMax: 30, withdrawPerDay: 25, delayMinSec: 45, delayMaxSec: 150,
    },
  },
  eingespielt: {
    label: "Eingespielt",
    hint: "Für Konten mit mehreren ruhigen Wochen: 15 Einladungen, 30 Besuche, 20 Nachrichten am Tag, langsam bis 20 / 40 / 40.",
    limits: {
      profile: "eingespielt", invitesPerDay: 15, invitesPerWeek: 100, visitsPerDay: 30, messagesPerDay: 20, rampPerWeek: 1,
      invitesMax: 20, visitsMax: 40, messagesMax: 40, withdrawPerDay: 25, delayMinSec: 45, delayMaxSec: 150,
    },
  },
};

export const PLAN_LABEL: Record<LinkedinPlan, string> = {
  basic: "Kein Premium (Basis)", premium: "Premium", sales_navigator: "Sales Navigator", recruiter: "Recruiter",
};

/** Bezahltes Abo: höheres Wochenlimit für eingespielte Konten und InMails möglich */
export const isPaidPlan = (plan: LinkedinPlan | null | undefined) => !!plan && plan !== "basic";

/**
 * Voreinstellung passend zum LinkedIn-Abo. Mit Premium/Sales Navigator dürfen eingespielte Konten
 * bis 150 Einladungen je 7 Tage; ohne Abo oder wenn unbekannt bleibt es bei 100.
 */
export function presetFor(key: Exclude<LimitProfile, "eigen">, plan: LinkedinPlan | null | undefined) {
  const p = LIMIT_PRESETS[key];
  if (key === "eingespielt" && isPaidPlan(plan)) {
    return { ...p, hint: `${p.hint} Mit ${PLAN_LABEL[plan!]}: bis 150 Einladungen je 7 Tage.`, limits: { ...p.limits, invitesPerWeek: 150 } };
  }
  return p;
}

/** Neue Konten starten im Testprofil. Höhere Werte sind eine bewusste Entscheidung in den Einstellungen. */
export const DEFAULT_ACCOUNT_LIMITS: AccountLimits = LIMIT_PRESETS.test.limits;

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
