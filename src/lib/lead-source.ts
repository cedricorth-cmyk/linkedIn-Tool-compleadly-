/**
 * Quelle je Funktion: Aus welchem Personenkreis holt sich die Funktion ihre Leute?
 * Gespeichert in settings.sources[Funktionsschlüssel] als Text:
 *   kampagne | zielgruppe:<id> | profilbesucher | vernetzte | alle
 */
export const SOURCE_FNS = ["einladen", "inmail", "nachricht1", "nachricht2", "liken", "firmen"] as const;
export type SourceFn = (typeof SOURCE_FNS)[number];

export type ParsedSource =
  | { kind: "kampagne" }
  | { kind: "zielgruppe"; audienceId: number }
  | { kind: "profilbesucher" }
  | { kind: "vernetzte" }
  | { kind: "alle" };

export const isSourceFn = (fn: string): fn is SourceFn => (SOURCE_FNS as readonly string[]).includes(fn);

/** Funktionen, die nur mit Vernetzten arbeiten: dort ist „Nur Vernetzte“ wählbar. Vernetzen und InMail brauchen Besuchte. */
export const needsConnected = (fn: string) => ["nachricht1", "nachricht2", "liken"].includes(fn);

export function parseSource(raw: string | undefined | null): ParsedSource {
  if (!raw) return { kind: "kampagne" };
  if (raw.startsWith("zielgruppe:")) {
    const id = Number(raw.slice(11));
    return Number.isInteger(id) && id > 0 ? { kind: "zielgruppe", audienceId: id } : { kind: "kampagne" };
  }
  if (raw === "profilbesucher" || raw === "vernetzte" || raw === "alle") return { kind: raw };
  return { kind: "kampagne" };
}

export function sourceLabel(raw: string | undefined | null, audiences: { id: number; name: string }[]): string {
  const p = parseSource(raw);
  switch (p.kind) {
    case "kampagne": return "Personen dieser Kampagne";
    case "profilbesucher": return "Profilbesucher";
    case "vernetzte": return "Alle Vernetzten";
    case "alle": return "Alle Kontakte";
    case "zielgruppe": return `Zielgruppe „${audiences.find((a) => a.id === p.audienceId)?.name ?? "gelöscht"}“`;
  }
}
