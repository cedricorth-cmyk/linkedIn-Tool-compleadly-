import Link from "next/link";
import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { WEEKDAYS } from "@/lib/defaults";
import { berlinDay, berlinTime } from "@/engine/time";
import { addDays, addMonths, mondayOf, monthGrid, plannedOn, toMin, type CalCampaign } from "@/lib/calendar";

const { campaigns, logEntries } = schema;

/** Farben je Kampagne (Reihenfolge nach Anlage) */
const COLORS = [
  "bg-sky-100 border-sky-400 text-sky-900", "bg-emerald-100 border-emerald-400 text-emerald-900",
  "bg-violet-100 border-violet-400 text-violet-900", "bg-amber-100 border-amber-400 text-amber-900",
  "bg-rose-100 border-rose-400 text-rose-900", "bg-teal-100 border-teal-400 text-teal-900",
];
const OFF = "border-dashed border-slate-300 bg-slate-50 text-slate-400";
const DAY_START = 6 * 60, DAY_END = 22 * 60;
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const short = (day: string) => `${Number(day.slice(8))}.${Number(day.slice(5, 7))}.`;

export default async function CalendarPage({ searchParams }: PageProps<"/kampagnen/kalender">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const sp = await searchParams;
  const view = sp.ansicht === "monat" ? "monat" : "woche";
  const today = berlinDay(new Date());
  const base = typeof sp.datum === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.datum) ? sp.datum : today;
  const days = view === "woche" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(base), i)) : monthGrid(base);
  const from = berlinTime(days[0], "00:00"), to = berlinTime(addDays(days.at(-1)!, 1), "00:00");

  const [rows, acts] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({
      campaignId: logEntries.campaignId,
      day: sql<string>`to_char(${logEntries.createdAt} at time zone 'Europe/Berlin', 'YYYY-MM-DD')`, n: count(),
    }).from(logEntries)
      .where(and(eq(logEntries.accountId, account.id), gte(logEntries.createdAt, from), lt(logEntries.createdAt, to), sql`${logEntries.kind} is not null`))
      .groupBy(logEntries.campaignId, sql`2`),
  ]);
  const camps: CalCampaign[] = rows.map((c) => ({ id: c.id, name: c.name, active: c.active, weekdays: c.weekdays, window: c.settings.window }));
  const color = new Map(rows.map((c, i) => [c.id, COLORS[i % COLORS.length]]));
  const done = new Map(acts.map((a) => [`${a.campaignId}|${a.day}`, a.n]));
  const pausedUntil = account.pausedUntil ? berlinDay(account.pausedUntil) : null;
  const paused = (day: string) => !!pausedUntil && day >= today && day <= pausedUntil;

  const step = view === "woche" ? (n: number) => addDays(base, 7 * n) : (n: number) => addMonths(base, n);
  const href = (d: string, v = view) => `/kampagnen/kalender?${new URLSearchParams({ ansicht: v, datum: d })}`;
  const title = view === "woche"
    ? `${short(days[0])} – ${short(days[6])}${days[6].slice(0, 4)}`
    : `${MONTHS[Number(base.slice(5, 7)) - 1]} ${base.slice(0, 4)}`;

  return (
    <div className="space-y-4">
      <nav className="text-sm text-slate-500"><Link href="/kampagnen" className="font-semibold text-brand">Kampagnen</Link> › Kalender</nav>
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="hidden size-10 place-items-center rounded-lg bg-brand-soft text-brand sm:grid"><CalendarDays size={20} /></span>
          <div className="min-w-[60%] flex-1">
            <h1 className="h1 mb-0">Kalender</h1>
            <p className="text-sm text-slate-500">Wann welche Kampagne läuft. Den Zeitplan änderst du je Kampagne unter „Allgemeine Einstellungen“.</p>
          </div>
          <div className="flex rounded-lg border border-slate-200 p-0.5 text-sm">
            {(["woche", "monat"] as const).map((v) => (
              <Link key={v} href={href(base, v)} className={`rounded-md px-3 py-1 ${view === v ? "bg-brand !text-white" : "!text-slate-600"}`}>{v === "woche" ? "Woche" : "Monat"}</Link>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href={href(step(-1))} className="btn-secondary px-2" aria-label="Zurück"><ChevronLeft size={16} /></Link>
          <Link href={href(today)} className="btn-secondary px-3">Heute</Link>
          <Link href={href(step(1))} className="btn-secondary px-2" aria-label="Weiter"><ChevronRight size={16} /></Link>
          <span className="ml-2 font-semibold">{title}</span>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {rows.map((c) => (
            <Link key={c.id} href={`/kampagnen/${c.id}/allgemein`} className="flex items-center gap-1.5 !text-slate-600">
              <span className={`inline-block size-3 rounded border ${c.active ? color.get(c.id) : OFF}`} />{c.name}{!c.active && " (deaktiviert)"}
            </Link>
          ))}
          <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded border-2 border-red-500" />Überschneidung</span>
          {pausedUntil && <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded bg-amber-200" />Pause bis {short(pausedUntil)}</span>}
        </div>

        {view === "woche" ? (
          <div className="grid gap-2 md:grid-cols-7">
            {days.map((day) => {
              const plan = plannedOn(day, camps);
              const isToday = day === today;
              return (
                <div key={day} className={`rounded-lg border ${isToday ? "border-brand" : "border-slate-200"} ${paused(day) ? "bg-amber-50" : ""}`}>
                  <div className={`border-b border-slate-100 px-2 py-1.5 text-sm ${isToday ? "font-semibold text-brand" : "text-slate-600"}`}>
                    {WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]} {short(day)}
                  </div>
                  {/* Handy: Liste, Desktop: Zeitleiste 6–22 Uhr */}
                  <div className="space-y-1 p-2 md:relative md:h-[420px] md:space-y-0 md:p-0">
                    {[8, 12, 16, 20].map((h) => (
                      <span key={h} aria-hidden style={{ top: `${((h * 60 - DAY_START) / (DAY_END - DAY_START)) * 100}%` }}
                        className="pointer-events-none absolute inset-x-0 hidden border-t border-slate-100 pl-1 text-[10px] text-slate-300 md:block">{h}:00</span>
                    ))}
                    {plan.length === 0 && <p className="text-xs text-slate-400 md:p-2">nichts geplant</p>}
                    {plan.map((c, i) => {
                      const s = Math.max(toMin(c.window.start), DAY_START), e = Math.min(toMin(c.window.end), DAY_END);
                      const top = ((s - DAY_START) / (DAY_END - DAY_START)) * 100, h = Math.max(((e - s) / (DAY_END - DAY_START)) * 100, 8);
                      const n = done.get(`${c.id}|${day}`);
                      return (
                        <Link key={c.id} href={`/kampagnen/${c.id}`}
                          style={{ ["--top" as string]: `${top}%`, ["--h" as string]: `${h}%`, ["--left" as string]: `${(i / plan.length) * 100}%`, ["--w" as string]: `${100 / plan.length}%` }}
                          className={`block rounded-md border px-2 py-1 text-xs md:absolute md:top-[var(--top)] md:left-[calc(var(--left)+2px)] md:h-[var(--h)] md:w-[calc(var(--w)-4px)] md:overflow-hidden ${c.active ? color.get(c.id) : OFF} ${c.conflict ? "ring-2 ring-red-500" : ""}`}>
                          <span className="block font-semibold">{c.name}</span>
                          <span className="block">{c.window.start}–{c.window.end}</span>
                          {n ? <span className="block">{n} Aktionen</span> : day < today ? <span className="block opacity-70">keine Aktionen</span> : null}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="grid min-w-[640px] grid-cols-7 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 text-xs">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => <div key={d} className="bg-slate-50 px-2 py-1 font-medium text-slate-500">{WEEKDAYS[d]}</div>)}
              {days.map((day) => {
                const inMonth = day.slice(0, 7) === base.slice(0, 7);
                return (
                  <Link key={day} href={href(day, "woche")}
                    className={`min-h-24 space-y-1 p-1.5 !no-underline ${paused(day) ? "bg-amber-50" : "bg-white"} ${inMonth ? "" : "opacity-40"}`}>
                    <span className={`inline-block rounded px-1 ${day === today ? "bg-brand font-semibold text-white" : "text-slate-600"}`}>{Number(day.slice(8))}</span>
                    {plannedOn(day, camps).map((c) => {
                      const n = done.get(`${c.id}|${day}`);
                      return (
                        <span key={c.id} className={`block truncate rounded border px-1 ${c.active ? color.get(c.id) : OFF} ${c.conflict ? "ring-1 ring-red-500" : ""}`}>
                          {c.name}{n ? ` · ${n}` : ""}
                        </span>
                      );
                    })}
                  </Link>
                );
              })}
            </div>
          </div>
        )}
        <p className="text-xs text-slate-500">Zahlen = ausgeführte Aktionen an dem Tag. Ein Tag mit zwei aktiven Kampagnen im selben Zeitfenster ist rot umrandet: Beide teilen sich dann die Tageslimits des Kontos.</p>
      </div>
    </div>
  );
}
