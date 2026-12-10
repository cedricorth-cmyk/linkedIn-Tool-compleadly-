import Link from "next/link";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { PauseControl } from "@/components/pause-control";
import { WEEKDAYS } from "@/lib/defaults";
import { berlinWeekday, fmtDateTime, STATUS_LABEL } from "@/lib/format";
import { LogLevelBadge } from "@/components/badges";

const { leads, campaigns, logEntries, runs } = schema;

export default async function Overview() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;

  const today = berlinWeekday();
  const [camps, byStatus, recent, [openReplies], nextRuns] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({ status: leads.status, n: count() }).from(leads).where(eq(leads.accountId, account.id)).groupBy(leads.status),
    db.select().from(logEntries).where(eq(logEntries.accountId, account.id)).orderBy(desc(logEntries.createdAt)).limit(8),
    db.select({ n: count() }).from(leads).where(and(
      eq(leads.accountId, account.id), eq(leads.status, "geantwortet"), isNull(leads.replyHandledAt),
    )),
    db.select({ r: runs, name: campaigns.name }).from(runs).innerJoin(campaigns, eq(runs.campaignId, campaigns.id))
      .where(and(eq(runs.accountId, account.id), inArray(runs.status, ["geplant", "laeuft"]))).orderBy(runs.plannedAt).limit(3),
  ]);
  const todays = camps.filter((c) => c.active && c.weekdays.includes(today));
  const statusCount = Object.fromEntries(byStatus.map((r) => [r.status, r.n]));

  return (
    <div className="space-y-6">
      <h1 className="h1">Übersicht · {account.name}</h1>
      <PauseControl account={account} />

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card">
          <p className="label">Heute ({WEEKDAYS[today]})</p>
          {todays.length ? todays.map((c) => (
            <Link key={c.id} href={`/kampagnen/${c.id}`} className="block font-medium text-[#0f3d5c] underline">{c.name}</Link>
          )) : <p className="text-slate-500">Keine Kampagne geplant</p>}
          {nextRuns.map(({ r, name }) => (
            <p key={r.id} className="mt-1 text-xs text-slate-600">
              {r.status === "laeuft" ? "Läuft gerade" : `Start ${fmtDateTime(r.plannedAt)}`}: {name}
            </p>
          ))}
        </div>
        <div className="card">
          <p className="label">Offene Antworten</p>
          <Link href="/antworten" className="text-2xl font-semibold text-[#0f3d5c]">{openReplies.n}</Link>
        </div>
        <div className="card">
          <p className="label">Tageslimits (Konto)</p>
          <p className="text-sm">
            {account.limits.invitesPerDay} Einladungen · {account.limits.visitsPerDay} Besuche · {account.limits.messagesPerDay} Nachrichten
          </p>
        </div>
      </div>

      <div className="card">
        <p className="label">Leads nach Status</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.entries(STATUS_LABEL).map(([key, label]) => (
            <Link key={key} href={`/leads?status=${key}`} className="rounded-md border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
              <span className="text-slate-500">{label}</span>{" "}
              <span className="font-semibold">{statusCount[key] ?? 0}</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="mb-2 flex items-center justify-between">
          <p className="label">Letzte Ereignisse</p>
          <Link href="/protokoll" className="text-sm underline">Ganzes Protokoll</Link>
        </div>
        <table className="table">
          <tbody>
            {recent.map((e) => (
              <tr key={e.id}>
                <td className="w-36 whitespace-nowrap text-slate-500">{fmtDateTime(e.createdAt)}</td>
                <td className="w-20"><LogLevelBadge level={e.level} /></td>
                <td><span className="font-medium">{e.action}</span> <span className="text-slate-600">{e.detail}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
