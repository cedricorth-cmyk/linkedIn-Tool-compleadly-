/**
 * Anrede-Logik (Sie-Form):
 * - Geschlecht bekannt  -> "Herr Müller" / "Frau Müller"
 * - Nachname abgekürzt  -> nur Vorname ("M." oder "." gilt als abgekürzt)
 * - Geschlecht unsicher -> "Vorname Nachname" (nicht raten)
 */
export type SalutationInput = {
  firstName: string;
  lastName: string;
  gender: "m" | "w" | null;
  /** Von Hand gesetzte Anrede, hat Vorrang */
  salutationOverride?: string | null;
};

/** Entfernt Zusätze wie ", MBA" oder "(Sie/Ihr)" am Nachnamen. */
export function cleanLastName(lastName: string): string {
  return lastName
    .split(",")[0]
    .replace(/\(.*?\)/g, "")
    .trim();
}

/** Akademische Titel, die vor dem Vornamen stehen können ("Dr. Hans", "Prof. Dr. Anna") */
const TITLE = /^(?:(?:prof|dr|dipl|ing|mag)\.?(?:-ing\.?)?(?:\s+|$))+/i;

/** Trennt Titel vom Vornamen: "Prof. Dr. Anna" -> { title: "Prof. Dr.", first: "Anna" } */
export function splitTitle(firstName: string): { title: string; first: string } {
  const t = firstName.trim();
  const m = t.match(TITLE);
  if (!m) return { title: "", first: t };
  const raw = m[0].trim();
  // Nur Dr. und Prof. gehören in die Anrede ("Herr Dr. Müller"), Dipl.-Ing. nicht
  const title = raw.split(/\s+/).filter((w) => /^(prof|dr)\.?$/i.test(w))
    .map((w) => (w.toLowerCase().startsWith("prof") ? "Prof." : "Dr.")).join(" ");
  return { title, first: t.slice(m[0].length).trim() };
}

export function isAbbreviated(lastName: string): boolean {
  const letters = cleanLastName(lastName).replace(/[.\s]/g, "");
  return letters.length <= 1;
}

export function salutation({ firstName, lastName, gender, salutationOverride }: SalutationInput): string {
  if (salutationOverride?.trim()) return salutationOverride.trim();
  const { title, first } = splitTitle(firstName);
  const last = cleanLastName(lastName);
  if (isAbbreviated(lastName)) return first || firstName.trim();
  const titled = title ? `${title} ${last}` : last;
  if (gender === "m") return `Herr ${titled}`;
  if (gender === "w") return `Frau ${titled}`;
  return `${title ? `${title} ` : ""}${first} ${last}`.replace(/\s+/g, " ").trim();
}

/**
 * Hinweise zu einem Nachrichtentext, angelehnt an die Empfehlungen von CompLeadly und LinkedIn:
 * kurz (höchstens 300 Zeichen), keine Links, keine Preise. Blockiert nichts, zeigt nur Warnungen.
 */
export function textWarnings(template: string): string[] {
  const t = template.trim();
  if (!t) return [];
  const w: string[] = [];
  const sample = renderMessage(t, { firstName: "Alexander", lastName: "Mustermann", gender: "m", company: "Musterfirma GmbH" }, "Max Mustermann");
  if (sample.length > 300) w.push(`Text ist mit Beispielnamen ${sample.length} Zeichen lang. Empfohlen sind höchstens 300.`);
  if (/https?:\/\/|www\.|calendly|\.(de|com|io)\//i.test(t)) w.push("Text enthält einen Link. Links in automatischen Nachrichten erhöhen das Risiko einer Einschränkung.");
  if (/\d\s?(€|eur\b|euro)|preis|rabatt|kostenlos|gratis/i.test(t)) w.push("Text nennt Preise oder Rabatte. In automatischen Nachrichten besser vermeiden.");
  return w;
}

export const PLACEHOLDERS = {
  "{{anrede}}": "Herr/Frau Nachname (siehe Regeln)",
  "{{vorname}}": "Vorname",
  "{{nachname}}": "Nachname",
  "{{firma}}": "Firma",
  "{{absender}}": "Absendername des Kontos",
} as const;

export function renderMessage(
  template: string,
  lead: SalutationInput & { company?: string | null },
  senderName = "",
): string {
  return template
    .replaceAll("{{absender}}", senderName)
    .replaceAll("{{anrede}}", salutation(lead))
    .replaceAll("{{vorname}}", lead.firstName.trim())
    .replaceAll("{{nachname}}", cleanLastName(lead.lastName))
    .replaceAll("{{firma}}", lead.company ?? "");
}

/** Findet Platzhalter, die es nicht gibt (Tippfehler im Text). */
export function unknownPlaceholders(template: string): string[] {
  const found = template.match(/\{\{[^}]*\}\}/g) ?? [];
  return [...new Set(found.filter((p) => !(p in PLACEHOLDERS)))];
}
