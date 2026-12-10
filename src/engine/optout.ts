/**
 * Erkennt klare Absagen oder Widersprüche in einer Antwort.
 * Jede Antwort stoppt die Automatik ohnehin; eine Absage setzt die Person zusätzlich auf die Sperrliste.
 */
const PATTERNS = [
  /kein(e|en)? (interesse|bedarf)/i,
  /nicht interessiert/i,
  /(keine|nicht) (weitere|mehr)[n]? (nachricht|anfrage|kontakt)/i,
  /nicht mehr (an)?schreiben/i,
  /bitte (keine|nicht)/i,
  /\babmelden\b/i,
  /\bstop+\b/i,
  /\bspam\b/i,
  /lassen sie mich in ruhe/i,
  /widersprech|widerspruch/i,
  /\bnot interested\b/i,
  /\bunsubscribe\b/i,
];

export function isOptOut(text: string): boolean {
  return PATTERNS.some((p) => p.test(text));
}
