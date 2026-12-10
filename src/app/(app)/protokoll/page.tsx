import Link from "next/link";
import { and, desc, eq, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { fmtDateTime } from "@/lib/format";
import { LogLevelBadge } from "@/components/badges";

const { logEntries, campaigns, leads } = schema;

export default async function LogPage({ searchParams }: PageProps<"/protokoll">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const level = (await searchParams).stufe;
  const where: SQL[] = [eq(logEntries.accountId, account.id)];
  if (level === "warnung" || level === "fehler" || level === "info") where.push(eq(logEntries.level, level));

  const rows = await db.select({
    e: logEntries, campaign: campaigns.name, first: leads.firstName, last: leads.lastName,
  }).from(logEntries)
    .leftJoin(campaigns, eq(logEntries.campaignId, campaigns.id))
    .leftJoin(leads, eq(logEntries.leadId, leads.id))
    .where(and(...where)).orderBy(desc(logEntries.createdAt), desc(logEntries.id)).limit(300);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="h1 mb-0">Protokoll</h1>
        {[["", "Alle"], ["info", "Info"], ["warnung", "Warnungen"], ["fehler", "Fehler"]].map(([v, l]) => (
          <Link key={v} href={v ? `/protokoll?stufe=${v}` : "/protokoll"}
            className={`rounded-md px-2 py-1 text-sm ${(level ?? "") === v ? "bg-[#0f3d5c] text-white" : "bg-white border border-slate-200"}`}>{l}</Link>
        ))}
      </div>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Zeit</th><th>Stufe</th><th>Aktion</th><th>Kampagne</th><th>Person</th><th>Details</th></tr></thead>
          <tbody>
            {rows.map(({ e, campaign, first, last }) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap text-slate-500">{fmtDateTime(e.createdAt)}</td>
                <td><LogLevelBadge level={e.level} /></td>
                <td className="font-medium">{e.action}</td>
                <td>{campaign ?? "–"}</td>
                <td>{e.leadId ? <Link className="underline" href={`/leads/${e.leadId}`}>{first} {last}</Link> : "–"}</td>
                <td className="text-slate-600">{e.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">Die letzten 300 Einträge.</p>
    </div>
  );
}
