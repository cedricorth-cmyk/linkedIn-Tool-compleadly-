const dt = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const d = new Intl.DateTimeFormat("de-DE", {
  timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric",
});

export const fmtDateTime = (v: Date | null | undefined) => (v ? dt.format(v) : "–");
export const fmtDate = (v: Date | null | undefined) => (v ? d.format(v) : "–");

/** Wochentag (0 = So) in Berliner Zeit */
export function berlinWeekday(now = new Date()): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", weekday: "short" }).format(now);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

export const STATUS_LABEL: Record<string, string> = {
  neu: "Neu",
  besucht: "Besucht",
  eingeladen: "Eingeladen",
  zurueckgezogen: "Zurückgezogen",
  vernetzt: "Vernetzt",
  nachricht1: "Nachricht 1",
  nachricht2: "Nachricht 2",
  geantwortet: "Geantwortet",
  inmail: "InMail gesendet",
  gesperrt: "Gesperrt",
};

export const SOURCE_LABEL: Record<string, string> = {
  zielgruppe: "Zielgruppe",
  profilbesucher: "Profilbesucher",
  compleadly_import: "Import CompLeadly",
  import: "CSV-Import",
};
