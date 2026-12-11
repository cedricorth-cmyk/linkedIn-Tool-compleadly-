import Link from "next/link";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { ArrowRight, Building2, CalendarClock, Check, ChevronLeft, ChevronRight, Eye, Info, MailPlus, MessageSquareReply, Send, ThumbsUp, Undo2, UserCheck, UserPlus } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { PauseControl } from "@/components/pause-control";
import { WEEKDAYS } from "@/lib/defaults";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { berlinDay, berlinTime, berlinWeekday } from "@/engine/time";

const { leads, campaigns, logEntries, runs } = schema;

/** Kacheln „Statistik heute“: Protokoll-Aktion -> Anzeige */
const TILES = [
  { label: "Besuchte Profile", actions: ["Profil besucht"], Icon: Eye },
  { label: "Vernetzungsanfragen", actions: ["Einladung gesendet"], Icon: UserPlus },
  { label: "Gefolgte Profile", actions: ["Gefolgt"], Icon: UserCheck },
  { label: "Kampagnennachrichten", actions: ["Nachricht 1 gesendet", "Nachricht 2 gesendet"], Icon: Send },
  { label: "InMails", actions: ["InMail gesendet"], Icon: MailPlus },
];

/** Was in „Aktivitäten“ als Ergebnis je Person erscheint */
const RESULT: Record<string, { text: string; tone: string; Icon: typeof Check; dot: string }> = {
  "Profil besucht": { text: "Profil besucht", tone: "text-slate-600", Icon: Eye, dot: "bg-sky-500" },
  Gefolgt: { text: "Gefolgt", tone: "text-slate-600", Icon: UserCheck, dot: "bg-sky-500" },
  "Einladung gesendet": { text: "Vernetzung gesendet", tone: "text-emerald-700", Icon: Check, dot: "bg-emerald-500" },
  "Einladung zurückgezogen": { text: "Einladung zurückgezogen", tone: "text-slate-600", Icon: Undo2, dot: "bg-slate-400" },
  "Nachricht 1 gesendet": { text: "Kampagnennachricht 1 gesendet", tone: "text-emerald-700", Icon: Check, dot: "bg-emerald-500" },
  "Nachricht 2 gesendet": { text: "Kampagnennachricht 2 gesendet", tone: "text-emerald-700", Icon: Check, dot: "bg-emerald-500" },
  "InMail gesendet": { text: "InMail gesendet", tone: "text-emerald-700", Icon: Check, dot: "bg-emerald-500" },
  "Beitrag geliked": { text: "Beitrag geliked", tone: "text-slate-600", Icon: ThumbsUp, dot: "bg-violet-500" },
  "Unternehmensseite gefolgt": { text: "Firma gefolgt", tone: "text-slate-600", Icon: Building2, dot: "bg-violet-500" },
  "Antwort erhalten": { text: "Hat geantwortet", tone: "text-brand", Icon: MessageSquareReply, dot: "bg-orange-500" },
  Übersprungen: { text: "Übersprungen", tone: "text-amber-700", Icon: ArrowRight, dot: "bg-brand" },
};

/** Farbe je Funktion bei „Übersprungene Profile“ */
const FN_TONE: Record<string, string> = {
  Besuchen: "bg-sky-100 text-sky-800",
  Profilbesucher: "bg-violet-100 text-violet-800",
  "Nachricht 1": "bg-emerald-100 text-emerald-800",
  Kampagnennachricht: "bg-emerald-100 text-emerald-800",
};

const time = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
const dayLabel = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short" });

function shiftDay(day: string, by: number) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

export default async function Overview({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;

  const now = new Date();
  const today = berlinDay(now);
  const sp = await searchParams;
  const tagParam = typeof sp.tag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.tag) && sp.tag <= today ? sp.tag : today;
  const since = berlinTime(today, "00:00");
  const weekStart = berlinTime(shiftDay(today, -6), "00:00");
  const skipFrom = berlinTime(tagParam, "00:00");
  const skipTo = berlinTime(shiftDay(tagParam, 1), "00:00");
  const month = new Date(since.getTime() - 30 * 86400_000);
  const dayExpr = sql<string>`to_char(${logEntries.createdAt} at time zone 'Europe/Berlin', 'YYYY-MM-DD')`;

  const [camps, [openReplies], nextRun, week, activities, [activityCount], skips, [acc30], [pending], [connected], [connectedToday]] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({ n: count() }).from(leads).where(and(eq(leads.accountId, account.id), eq(leads.status, "geantwortet"), isNull(leads.replyHandledAt))),
    db.select({ r: runs, name: campaigns.name }).from(runs).innerJoin(campaigns, eq(runs.campaignId, campaigns.id))
      .where(and(eq(runs.accountId, account.id), inArray(runs.status, ["geplant", "laeuft"]))).orderBy(desc(runs.status), asc(runs.plannedAt)).limit(1),
    db.select({ day: dayExpr, action: logEntries.action, n: count() }).from(logEntries)
      .where(and(eq(logEntries.accountId, account.id), gte(logEntries.createdAt, weekStart), inArray(logEntries.action, TILES.flatMap((t) => t.actions))))
      .groupBy(dayExpr, logEntries.action),
    db.select({ e: logEntries, first: leads.firstName, last: leads.lastName }).from(logEntries).innerJoin(leads, eq(logEntries.leadId, leads.id))
      .where(and(eq(logEntries.accountId, account.id), gte(logEntries.createdAt, since), inArray(logEntries.action, Object.keys(RESULT))))
      .orderBy(desc(logEntries.createdAt)).limit(15),
    db.select({ n: count() }).from(logEntries)
      .where(and(eq(logEntries.accountId, account.id), gte(logEntries.createdAt, since), isNotNull(logEntries.leadId), inArray(logEntries.action, Object.keys(RESULT)))),
    db.select({ detail: logEntries.detail, n: count() }).from(logEntries)
      .where(and(eq(logEntries.accountId, account.id), eq(logEntries.action, "Übersprungen"), gte(logEntries.createdAt, skipFrom), lt(logEntries.createdAt, skipTo)))
      .groupBy(logEntries.detail).orderBy(desc(count())),
    db.select({
      invited: sql<number>`count(*)::int`,
      accepted: sql<number>`count(*) filter (where ${leads.connectedAt} is not null)::int`,
    }).from(leads).where(and(eq(leads.accountId, account.id), isNotNull(leads.invitedAt), gte(leads.invitedAt, month))),
    db.select({ n: count() }).from(leads).where(and(eq(leads.accountId, account.id), eq(leads.status, "eingeladen"))),
    db.select({ n: count() }).from(leads).where(and(eq(leads.accountId, account.id), isNotNull(leads.connectedAt), isNotNull(leads.invitedAt))),
    db.select({ n: count() }).from(leads).where(and(eq(leads.accountId, account.id), gte(leads.connectedAt, since), isNotNull(leads.invitedAt))),
  ]);

  const days = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6));
  const tiles = TILES.map((t) => {
    const perDay = days.map((d) => week.filter((w) => w.day === d && t.actions.includes(w.action)).reduce((a, w) => a + w.n, 0));
    return { ...t, today: perDay[6], perDay, sum: perDay.reduce((a, b) => a + b, 0) };
  });
  const rate = acc30.invited ? (acc30.accepted / acc30.invited) * 100 : null;
  const next = nextRun[0];
  const weekday = berlinWeekday(now);

  return (
    <div className="space-y-4">
      {/* Status: was als Nächstes kommt und was auf dich wartet */}
      <div className="card grid gap-4 md:grid-cols-2">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><CalendarClock size={20} /></span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Als Nächstes</p>
            <p className="font-semibold text-slate-800">
              {!next ? "Kein Lauf geplant" : next.r.status === "laeuft" ? `Läuft gerade: ${next.name}` : `${next.name}, ${fmtDateTime(next.r.plannedAt)}`}
            </p>
            {!next && <Link href="/kampagnen" className="text-sm font-semibold text-brand">Kampagne aktivieren</Link>}
          </div>
        </div>
        <div className="flex items-start gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-full ${openReplies.n ? "bg-orange-100 text-orange-600" : "bg-slate-100 text-slate-500"}`}><MessageSquareReply size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Wartet auf dich</p>
            <p className="font-semibold text-slate-800">{openReplies.n ? `${openReplies.n} ${openReplies.n === 1 ? "Antwort wartet" : "Antworten warten"} auf dich` : "Nichts offen"}</p>
            {openReplies.n > 0 && <Link href="/antworten" className="btn-primary mt-2 inline-flex">Antworten öffnen</Link>}
          </div>
        </div>
      </div>

      <PauseControl account={account} />

      {/* Statistik heute mit 7-Tage-Verlauf */}
      <div className="card">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Statistik heute <span className="ml-1 text-sm font-normal text-slate-500">{fmtDate(now)}</span></h2>
          <Link href="/protokoll" className="text-sm font-semibold text-brand">Protokoll</Link>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {tiles.map((t) => {
            const max = Math.max(1, ...t.perDay);
            return (
              <div key={t.label} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-start gap-2 text-xs font-medium text-slate-600">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><t.Icon size={14} /></span>
                  {t.label}
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-800">{t.today}</p>
                <div className="mt-2 flex h-8 items-end gap-1" aria-label={`Letzte 7 Tage: ${t.perDay.join(", ")}`}>
                  {t.perDay.map((v, i) => (
                    <div key={days[i]} className="flex-1" title={`${dayLabel.format(berlinTime(days[i], "12:00"))}: ${v}`}>
                      <div className={`w-full rounded-sm ${i === 6 ? "bg-brand" : "bg-brand/30"}`} style={{ height: `${Math.max(2, (v / max) * 32)}px` }} />
                    </div>
                  ))}
                </div>
                <p className="mt-1 text-xs text-slate-500">7 Tage: {t.sum}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Stand */}
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Stand</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat href="/antworten" label="Offene Antworten" value={openReplies.n} Icon={MessageSquareReply} />
          <Stat href="/leads?status=vernetzt" label="Vernetzt über das Tool" Icon={UserCheck} value={connected.n} note={connectedToday.n ? `+${connectedToday.n} heute` : undefined} />
          <Stat href="/leads?status=eingeladen" label="Offene Einladungen" Icon={UserPlus} value={pending.n} note={`Stand ${fmtDate(now)}`} />
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-medium text-slate-600">Annahmerate (30 Tage)</p>
            <p className="mt-1 text-2xl font-bold">{rate === null ? "–" : `${rate.toFixed(1).replace(".", ",")} %`}</p>
            <p className="text-xs text-slate-500">{acc30.accepted} von {acc30.invited} angenommen</p>
            <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-brand" style={{ width: `${Math.min(100, rate ?? 0)}%` }} /></div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Kampagnen */}
        <div className="card">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold">Kampagnen</h2>
            <Link href="/kampagnen" className="text-sm font-semibold text-brand">Alle anzeigen</Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {camps.map((c) => (
              <li key={c.id}>
                <Link href={`/kampagnen/${c.id}`} className="flex items-center justify-between gap-3 py-2.5 !text-slate-800">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{c.name}</span>
                    <span className="text-xs text-slate-500">{[1, 2, 3, 4, 5, 6, 0].filter((d) => c.weekdays.includes(d)).map((d) => WEEKDAYS[d]).join(" ")}{c.active && c.weekdays.includes(weekday) ? " · heute dran" : ""}</span>
                  </span>
                  <span className={`pill shrink-0 ${c.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{c.active ? "Aktiv" : "Deaktiviert"}</span>
                </Link>
              </li>
            ))}
            {camps.length === 0 && <li className="py-2 text-sm text-slate-500">Noch keine Kampagne.</li>}
          </ul>
        </div>

        {/* Übersprungene Profile je Grund */}
        <div className="card">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold">Übersprungene Profile</h2>
            <div className="flex items-center gap-1 text-sm">
              <Link href={`/?tag=${shiftDay(tagParam, -1)}`} className="rounded p-1 hover:bg-slate-100" aria-label="Tag davor"><ChevronLeft size={16} /></Link>
              <span className="min-w-20 text-center">{tagParam === today ? "Heute" : fmtDate(berlinTime(tagParam, "12:00"))}</span>
              {tagParam < today
                ? <Link href={`/?tag=${shiftDay(tagParam, 1)}`} className="rounded p-1 hover:bg-slate-100" aria-label="Tag danach"><ChevronRight size={16} /></Link>
                : <span className="p-1 text-slate-300"><ChevronRight size={16} /></span>}
            </div>
          </div>
          <ul className="space-y-2">
            {skips.map((s) => {
              const [fn, reason] = (s.detail ?? "").split(" · ");
              return (
                <li key={s.detail} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm text-slate-800">{reason ?? fn}</span>
                    {reason && <span className={`pill mt-1 text-[11px] ${FN_TONE[fn] ?? "bg-slate-100 text-slate-700"}`}>{fn}</span>}
                  </span>
                  <span className="text-lg font-bold text-slate-700">{s.n}</span>
                </li>
              );
            })}
            {skips.length === 0 && <li className="text-sm text-slate-500">An diesem Tag wurde niemand übersprungen.</li>}
          </ul>
        </div>
      </div>

      {/* Aktivitäten je Person */}
      <div className="card">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">Aktivitäten</h2>
          <span className="pill bg-brand-soft text-brand">{activityCount.n} heute</span>
        </div>
        <ul className="divide-y divide-slate-100">
          {activities.map(({ e, first, last }) => {
            const r = RESULT[e.action];
            const why = e.action === "Übersprungen" ? e.detail?.split(" · ")[1] : null;
            return (
              <li key={e.id} className="flex items-center gap-3 py-2.5">
                <span className={`grid size-8 shrink-0 place-items-center rounded-full text-white ${r.dot}`}><r.Icon size={16} strokeWidth={2.5} aria-hidden /></span>
                <Link href={`/leads/${e.leadId}`} className="min-w-0 flex-1 !text-slate-800">
                  <span className="block truncate font-semibold">{first} {last}</span>
                  <span className="block truncate text-sm"><span className={`font-medium ${r.tone}`}>{r.text}{why ? ":" : ""}</span>{why ? <span className="text-slate-500"> {why}</span> : null}</span>
                </Link>
                <span className="shrink-0 text-xs text-slate-500">{time.format(e.createdAt)}</span>
                {e.detail && <span title={e.detail} className="shrink-0 text-slate-400"><Info size={16} aria-label={e.detail} /></span>}
              </li>
            );
          })}
          {activities.length === 0 && <li className="py-2 text-sm text-slate-500">Heute noch keine Aktivitäten.</li>}
        </ul>
        <Link href="/protokoll" className="mt-3 inline-block text-sm font-semibold text-brand">Ganzes Protokoll</Link>
      </div>
    </div>
  );
}

function Stat({ label, value, note, href, Icon }: { label: string; value: number | string; note?: string; href: string; Icon: typeof Check }) {
  return (
    <Link href={href} className="block rounded-xl border border-slate-200 p-3 !text-slate-800 hover:border-brand/40">
      <p className="flex items-center gap-1.5 text-xs font-medium text-slate-600"><Icon size={14} className="text-brand" aria-hidden /> {label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </Link>
  );
}
