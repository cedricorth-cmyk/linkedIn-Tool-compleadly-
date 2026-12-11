import type { CampaignSettings } from "@/db/schema";

/** Schritte eines Laufs in der Standard-Reihenfolge (wie bisher fest eingebaut) */
export const DEFAULT_ORDER = ["profilbesucher", "besuchen", "inmail", "einladen", "zurueckziehen", "nachricht1", "nachricht2", "liken", "firmen"] as const;
export type StepKey = (typeof DEFAULT_ORDER)[number];
export const isStepKey = (k: string): k is StepKey => (DEFAULT_ORDER as readonly string[]).includes(k);
/** Höchstens so viele Einträge (gegen versehentlich endlose Listen) */
export const MAX_STEPS = 20;

/** Gültige Reihenfolge der Kampagne (fehlend = Standard) */
export function stepOrder(s: Pick<CampaignSettings, "order">): StepKey[] {
  const o = (s.order ?? []).filter(isStepKey);
  return o.length ? o.slice(0, MAX_STEPS) : [...DEFAULT_ORDER];
}

/** Zähler im Lauf-Ergebnis je Schritt */
export const SUMMARY_KEY: Record<StepKey, string> = {
  profilbesucher: "profilbesucherEingeladen", besuchen: "besucht", inmail: "inmails", einladen: "eingeladen",
  zurueckziehen: "zurueckgezogen", nachricht1: "nachricht1", nachricht2: "nachricht2", liken: "geliked", firmen: "firmenGefolgt",
};

const minus = (n: number, used: number) => Math.max(0, n - used);

/**
 * Für einen weiteren Durchgang derselben Funktion im selben Lauf: Mengen um das schon Erledigte kürzen.
 * So gilt das Limit für alle Durchgänge zusammen (der zweite Durchgang holt nur nach, was der erste nicht geschafft hat).
 */
export function reduceForRepeat(fn: StepKey, s: CampaignSettings, used: number): CampaignSettings {
  if (used <= 0) return s;
  switch (fn) {
    case "profilbesucher": return { ...s, visitorInvites: { max: minus(s.visitorInvites.max, used) } };
    case "besuchen": return { ...s, visitFollow: { min: minus(s.visitFollow.min, used), max: minus(s.visitFollow.max, used) } };
    case "inmail": return { ...s, inmail: { max: minus(s.inmail?.max ?? 0, used) } };
    case "einladen": return { ...s, invites: { min: minus(s.invites.min, used), max: minus(s.invites.max, used) } };
    case "zurueckziehen": return { ...s, withdraw: { ...s.withdraw, max: minus(s.withdraw.max, used) } };
    case "nachricht1": return { ...s, message1: { ...s.message1, max: minus(s.message1.max, used) } };
    case "nachricht2": return { ...s, message2: { ...s.message2, max: minus(s.message2.max, used) } };
    case "liken": return { ...s, likePosts: { max: minus(s.likePosts?.max ?? 0, used) } };
    case "firmen": return { ...s, followCompany: { max: minus(s.followCompany?.max ?? 0, used) } };
  }
}
