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
};

/** Entfernt Zusätze wie ", MBA" oder "(Sie/Ihr)" am Nachnamen. */
export function cleanLastName(lastName: string): string {
  return lastName
    .split(",")[0]
    .replace(/\(.*?\)/g, "")
    .trim();
}

export function isAbbreviated(lastName: string): boolean {
  const letters = cleanLastName(lastName).replace(/[.\s]/g, "");
  return letters.length <= 1;
}

export function salutation({ firstName, lastName, gender }: SalutationInput): string {
  const first = firstName.trim();
  const last = cleanLastName(lastName);
  if (isAbbreviated(lastName)) return first;
  if (gender === "m") return `Herr ${last}`;
  if (gender === "w") return `Frau ${last}`;
  return `${first} ${last}`.trim();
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
