/** Zeit-Helfer für Europe/Berlin (Sommer- und Winterzeit). */
const TZ = "Europe/Berlin";

const partsFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "short",
});

export function berlinParts(date: Date) {
  const p = Object.fromEntries(partsFmt.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year), month: Number(p.month), day: Number(p.day),
    hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** Tag in Berlin als YYYY-MM-DD */
export function berlinDay(date: Date): string {
  const p = berlinParts(date);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** 0 = Sonntag … 6 = Samstag, in Berliner Zeit */
export function berlinWeekday(date: Date): number {
  return berlinParts(date).weekday;
}

function offsetMinutes(date: Date): number {
  const p = berlinParts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

/** Uhrzeit "HH:MM" an einem Berliner Tag als echter Zeitpunkt */
export function berlinTime(day: string, hhmm: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let t = guess - offsetMinutes(new Date(guess)) * 60000;
  t = guess - offsetMinutes(new Date(t)) * 60000;
  return new Date(t);
}

export function startOfBerlinDay(date: Date): Date {
  return berlinTime(berlinDay(date), "00:00");
}

/** Montag der Woche (Berlin) als YYYY-MM-DD */
export function berlinMonday(date: Date): string {
  const wd = berlinWeekday(date);
  const back = (wd + 6) % 7;
  return berlinDay(new Date(date.getTime() - back * 86400_000));
}
