/** Kalender-Helfer für Tage als "YYYY-MM-DD" (rein, ohne Zeitzone) */

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** 0 = Sonntag … 6 = Samstag */
export function weekdayOf(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function mondayOf(day: string): string {
  return addDays(day, -((weekdayOf(day) + 6) % 7));
}

/** Tage, die das Monatsraster zeigt (volle Wochen Mo–So) */
export function monthGrid(day: string): string[] {
  const first = `${day.slice(0, 7)}-01`;
  const start = mondayOf(first);
  const [y, m] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const end = addDays(mondayOf(last), 6);
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export function addMonths(day: string, n: number): string {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
}

const toMin = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

export type CalCampaign = { id: number; name: string; active: boolean; weekdays: number[]; window: { start: string; end: string } };

/** Kampagnen, die an diesem Tag laut Zeitplan dran sind, mit Konflikt-Kennung (überlappende aktive Zeitfenster) */
export function plannedOn(day: string, camps: CalCampaign[]) {
  const wd = weekdayOf(day);
  const list = camps.filter((c) => c.weekdays.includes(wd));
  return list.map((c) => ({
    ...c,
    conflict: c.active && list.some((o) => o.id !== c.id && o.active
      && toMin(o.window.start) < toMin(c.window.end) && toMin(c.window.start) < toMin(o.window.end)),
  }));
}

export { toMin };
