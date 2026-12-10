import Link from "next/link";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Eye, Inbox, Mail, MailPlus, Percent, Send, ThumbsUp, UserCheck, UserPlus, Users } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { PauseControl } from "@/components/pause-control";
import { WEEKDAYS } from "@/lib/defaults";
import { berlinWeekday, fmtDate, fmtDateTime, fmtRelative, STATUS_LABEL } from "@/lib/format";
import { startOfBerlinDay } from "@/engine/time";

const { leads, campaigns, logEntries, runs } = schema;

const DOT: Record<string, string> = { info: "bg-brand", warnung: "bg-amber-500", fehler: "bg-red-500" };

export default async function Overview() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;

  const today = berlinWeekday();
  const since = startOfBerlinDay(new Date());
  const month = new Date(since.getTime() - 30 * 86400_000);
  const [camps, byStatus, recent, [openReplies], nextRuns, kinds, [acc30], [pending]] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({ status: leads.status, n: count() }).from(leads).where(eq(leads.accountId, account.id)).groupBy(leads.status),
    db.select().from(logEntries).where(eq(logEntries.accountId, account.id)).orderBy(desc(logEntries.createdAt)).limit(10),
    db.select({ n: count() }).from(leads).where(and(eq(leads.accountId, account.id), eq(leads.status, "geantwortet"), isNull(leads.replyHandledAt))),
    db.select({ r: runs, name: campaigns.name }).from(runs).innerJoin(campaigns, eq(runs.campaignId, campaigns.id))
      .where(and(eq(runs.accountId, account.id), inArray(runs.status, ["geplant", "laeuft"]))).orderBy(runs.plannedAt).limit(3),
    db.select({ action: logEntries.action, n: count() }).from(logEntries)
      .where(and(eq(logEntries.accountId, account.id), gte(logEntries.createdAt, since))).groupBy(logEntries.action),
    db.select({
      invited: sql<number>`count(*)::int`,
      accepted: sql<number>`count(*) filter (where ${leads.connectedAt} is not null)::int`,
    }).from(leads).where(and(eq(leads.accountId, account.id), isNotNull(leads.invitedAt), gte(leads.invitedAt, month))),
    db.select({ n: count() }).from(leads).where(and(eq(leads.accountId, account.id), eq(leads.status, "eingeladen"))),
  ]);
  const todays = camps.filter((c) => c.active && c.weekdays.includes(today));
  const statusCount = Object.fromEntries(byStatus.map((r) => [r.status, r.n]));
  const total = byStatus.reduce((a, r) => a + r.n, 0);
  const k = (a: string) => kinds.find((x) => x.action === a)?.n ?? 0;
  const tiles = [
    { label: "Besuchte Profile", value: k("Profil besucht"), Icon: Eye },
    { label: "Gesendete Vernetzungen", value: k("Einladung gesendet"), Icon: UserPlus },
    { label: "Gefolgte Profile", value: k("Gefolgt"), Icon: UserCheck },
    { label: "Nachrichten", value: k("Nachricht 1 gesendet") + k("Nachricht 2 gesendet"), Icon: Send },
    { label: "InMails", value: k("InMail gesendet"), Icon: MailPlus },
    { label: "Beiträge geliked", value: k("Beitrag geliked"), Icon: ThumbsUp },
  ];
  const rate = acc30.invited ? Math.round((acc30.accepted / acc30.invited) * 100) : null;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-4">
        <div className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="h1">Willkommen, {user.name.split(" ")[0]}</h1>
              <p className="text-sm text-slate-500">Konto {account.name} · heute {WEEKDAYS[today]}: {todays.length ? todays.map((c) => c.name).join(", ") : "keine Kampagne geplant"}</p>
            </div>
            <Link href="/kampagnen" className="btn-primary">Kampagnen öffnen</Link>
          </div>
          {nextRuns.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2 text-xs">
              {nextRuns.map(({ r, name }) => (
                <li key={r.id} className="pill bg-brand-soft text-brand">
                  {r.status === "laeuft" ? "Läuft gerade" : `Start ${fmtDateTime(r.plannedAt)}`}: {name}
                </li>
              ))}
            </ul>
          )}
        </div>

        <PauseControl account={account} />

        <div className="card">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-bold">Statistik heute <span className="ml-1 text-sm font-normal text-slate-500">{fmtDate(new Date(since.getTime() + 12 * 3600_000))}</span></h2>
            <Link href="/protokoll" className="text-sm font-semibold text-brand">Mehr anzeigen</Link>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map((t) => (
              <div key={t.label} className="rounded-xl border border-slate-200 p-3">
                <div className="flex items-start gap-2 text-xs font-medium text-slate-600">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand"><t.Icon size={14} /></span>
                  {t.label}
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-800">{t.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi href="/antworten" label="Offene Antworten" value={openReplies.n} Icon={Inbox} />
          <Kpi href="/leads" label="Leads gesamt" value={total} Icon={Users} />
          <Kpi href="/leads?status=eingeladen" label="Ausstehende Einladungen" value={pending.n} Icon={Mail} />
          <Kpi label="Annahmerate (30 Tage)" value={rate === null ? "–" : `${rate} %`} note={`${acc30.accepted} von ${acc30.invited} angenommen`} Icon={Percent} />
        </div>

        <div className="card">
          <h2 className="mb-3 text-lg font-bold">Leads nach Status</h2>
          <div className="flex flex-wrap gap-2">
            {Object.entries(STATUS_LABEL).map(([key, label]) => (
              <Link key={key} href={`/leads?status=${key}`} className="rounded-lg border border-slate-200 px-3 py-2 text-sm hover:border-brand/40 hover:bg-brand-soft">
                <span className="text-slate-500">{label}</span> <span className="font-bold">{statusCount[key] ?? 0}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>

      <aside className="card h-fit">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Aktivitäten</h2>
          <span className="pill bg-brand-soft text-brand">{kinds.reduce((a, x) => a + x.n, 0)} heute</span>
        </div>
        <ol className="relative space-y-4 border-l-2 border-slate-100 pl-5">
          {recent.map((e) => (
            <li key={e.id} className="relative">
              <span className={`absolute -left-[27px] top-1 size-3 rounded-full ring-4 ring-white ${DOT[e.level] ?? "bg-brand"}`} />
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-slate-800">{e.action}</p>
                <p className="shrink-0 text-xs text-slate-500">{fmtRelative(e.createdAt)}</p>
              </div>
              {e.detail && <p className="line-clamp-2 text-xs text-slate-500">{e.detail}</p>}
            </li>
          ))}
          {recent.length === 0 && <li className="text-sm text-slate-500">Noch keine Aktivitäten.</li>}
        </ol>
        <Link href="/protokoll" className="mt-4 inline-block text-sm font-semibold text-brand">Ganzes Protokoll</Link>
      </aside>
    </div>
  );
}

function Kpi({ label, value, note, href, Icon }: { label: string; value: number | string; note?: string; href?: string; Icon: typeof Inbox }) {
  const body = (
    <>
      <div className="flex items-center gap-2 text-xs font-medium text-slate-600"><Icon size={15} className="text-brand" /> {label}</div>
      <p className="mt-2 text-2xl font-bold">{value}</p>
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </>
  );
  return href ? <Link href={href} className="card block p-4 hover:border-brand/40">{body}</Link> : <div className="card p-4">{body}</div>;
}
