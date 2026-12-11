/** Checkliste, bevor eine automatische Warn-Pause vorzeitig beendet wird */
export const RESUME_CHECKS = [
  { key: "linkedin", label: "Ich habe LinkedIn selbst geöffnet, dort ist kein Hinweis mehr offen" },
  { key: "fragen", label: "Fragen oder Ausweisprüfung von LinkedIn sind erledigt" },
  { key: "verbunden", label: "Das Konto ist hier verbunden (nicht „getrennt“)" },
] as const;

/** Läuft noch eine automatische Pause (nach Warnung von LinkedIn)? */
export function isEarlyAutoPause(a: { paused: boolean; pauseReason: string | null; pausedUntil: Date | null }, now = new Date()): boolean {
  return !!(a.paused && a.pauseReason?.startsWith("Automatisch") && a.pausedUntil && a.pausedUntil > now);
}
