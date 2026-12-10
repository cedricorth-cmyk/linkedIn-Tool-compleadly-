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

/** „vor 5 Minuten“, „vor 3 Stunden“, sonst Datum */
export function fmtRelative(v: Date, now = new Date()): string {
  const min = Math.round((now.getTime() - v.getTime()) / 60_000);
  if (min < 1) return "gerade eben";
  if (min < 60) return `vor ${min} Min.`;
  const h = Math.round(min / 60);
  if (h < 24) return `vor ${h} ${h === 1 ? "Stunde" : "Stunden"}`;
  return fmtDate(v);
}
