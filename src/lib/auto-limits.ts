import type { AutoFn, CampaignSettings } from "@/db/schema";

export const AUTO_FNS: AutoFn[] = ["besuchen", "einladen", "nachricht1", "nachricht2", "zurueckziehen", "liken", "firmen"];

/**
 * Automatisch: so viele Besuche, wie „Vernetzen“ braucht, plus 5 Puffer für übersprungene Profile
 * (wie CompLeadly „Profilbesuche fürs Folgen + 5“). Ist Vernetzen aus, gilt das Besuchslimit des Kontos.
 */
export function autoVisitCount(visitBudget: number, inviteTarget: number): number {
  return inviteTarget > 0 ? Math.min(visitBudget, inviteTarget + 5) : visitBudget;
}

/** Tageslimit einer Funktion im Automatik-Modus (null = von Hand eingestellt) */
export function autoLimit(fn: string, s: CampaignSettings, today: { invites: number; visits: number; messages: number }, withdrawPerDay: number): number | null {
  if (!s.auto?.[fn as AutoFn]) return null;
  switch (fn) {
    case "besuchen": return autoVisitCount(today.visits, s.auto?.einladen ? today.invites : s.invites.max);
    case "einladen": return today.invites;
    case "nachricht1": case "nachricht2": return today.messages;
    case "zurueckziehen": return withdrawPerDay;
    // Wie in CompLeadly („VisitLikesCount“): so viele Likes wie Besuche, nie mehr als das Besuchslimit des Kontos
    case "liken": return today.visits;
    // CompLeadly erlaubt höchstens 15 Firmen je Lauf
    case "firmen": return Math.min(today.visits, 15);
    default: return null;
  }
}
