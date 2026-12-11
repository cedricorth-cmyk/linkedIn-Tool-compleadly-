import type { AccountLimits } from "@/db/schema";
import { randInt, type Rng } from "./rng";

export const DEFAULT_DELAY = { min: 45, max: 150 };
/** LinkedIn zählt Einladungen je 7 Tage. Ohne Premium liegt die Grenze erfahrungsgemäß bei 100 bis 150. */
export const DEFAULT_INVITES_PER_WEEK = 100;

/** Tagesbudget für Einladungen zusätzlich durch das Wochenlimit (rollierende 7 Tage) deckeln */
export function capByWeek(dailyRemaining: number, perWeek: number | undefined, usedLast7Days: number): number {
  return Math.max(0, Math.min(dailyRemaining, (perWeek ?? DEFAULT_INVITES_PER_WEEK) - usedLast7Days));
}

/**
 * Tageslimit mit langsamer Steigerung: Startwert + Steigerung je volle Woche,
 * höchstens bis zur Obergrenze (z. B. dem Wert aus der Kampagne).
 */
export function rampedLimit(base: number, rampPerWeek: number, rampStartedAt: Date, now: Date, cap: number): number {
  const weeks = Math.max(0, Math.floor((now.getTime() - rampStartedAt.getTime()) / (7 * 86400_000)));
  return Math.max(0, Math.min(cap, base + weeks * rampPerWeek));
}

export type DailyBudget = { invites: number; visits: number; messages: number };

/** Was heute noch erlaubt ist, nach Abzug des bereits Verbrauchten */
export function remainingBudget(
  limits: AccountLimits, rampStartedAt: Date, now: Date, caps: DailyBudget, used: DailyBudget,
): DailyBudget {
  return {
    invites: Math.max(0, rampedLimit(limits.invitesPerDay, limits.rampPerWeek, rampStartedAt, now, caps.invites) - used.invites),
    visits: Math.max(0, rampedLimit(limits.visitsPerDay, limits.rampPerWeek, rampStartedAt, now, caps.visits) - used.visits),
    messages: Math.max(0, rampedLimit(limits.messagesPerDay, limits.rampPerWeek, rampStartedAt, now, caps.messages) - used.messages),
  };
}

/** Anzahl für diesen Lauf: zufällig zwischen von und bis, aber nie über dem Rest-Budget */
export function pickCount(rng: Rng, min: number, max: number, budget: number): number {
  return Math.max(0, Math.min(budget, randInt(rng, min, max)));
}

export function delaySeconds(rng: Rng, limits: AccountLimits): number {
  const min = limits.delayMinSec ?? DEFAULT_DELAY.min;
  const max = Math.max(min, limits.delayMaxSec ?? DEFAULT_DELAY.max);
  return randInt(rng, min, max);
}
