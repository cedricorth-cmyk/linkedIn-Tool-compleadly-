import Link from "next/link";
import { and, count, desc, eq, ilike, or, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { fmtDate, SOURCE_LABEL, STATUS_LABEL } from "@/lib/format";
import { StatusBadge } from "@/components/badges";

const { leads, campaigns } = schema;
const PAGE = 50;
type Status = (typeof leads.status.enumValues)[number];

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const status = str("status");
  const campaignId = Number(str("kampagne")) || null;
  const q = str("q").trim();
  const page = Math.max(1, Number(str("seite")) || 1);

  const where: SQL[] = [eq(leads.accountId, account.id)];
  if (status && status in STATUS_LABEL) where.push(eq(leads.status, status as Status));
  if (campaignId) where.push(eq(leads.campaignId, campaignId));
  if (q) where.push(or(
    ilike(leads.firstName, `%${q}%`), ilike(leads.lastName, `%${q}%`), ilike(leads.company, `%${q}%`),
  )!);

  const [camps, rows, [total]] = await Promise.all([
    db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns).where(eq(campaigns.accountId, account.id)),
    db.select().from(leads).where(and(...where)).orderBy(desc(leads.createdAt), desc(leads.id)).limit(PAGE).offset((page - 1) * PAGE),
    db.select({ n: count() }).from(leads).where(and(...where)),
  ]);
  const campName = new Map(camps.map((c) => [c.id, c.name]));
  const pages = Math.max(1, Math.ceil(total.n / PAGE));
  const link = (p: number) => `/leads?${new URLSearchParams({ ...(status && { status }), ...(campaignId && { kampagne: String(campaignId) }), ...(q && { q }), seite: String(p) })}`;

  return (
    <div>
      <h1 className="h1">Leads <span className="text-base font-normal text-slate-500">({total.n})</span></h1>
      <form className="card mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="q">Suche</label>
          <input className="input" id="q" name="q" defaultValue={q} placeholder="Name oder Firma" />
        </div>
        <div>
          <label className="label" htmlFor="status">Status</label>
          <select className="input" id="status" name="status" defaultValue={status}>
            <option value="">Alle</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="kampagne">Kampagne</label>
          <select className="input" id="kampagne" name="kampagne" defaultValue={campaignId ?? ""}>
            <option value="">Alle</option>
            {camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <button className="btn-primary">Filtern</button>
        <Link href="/leads" className="btn-secondary">Zurücksetzen</Link>
      </form>

      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead>
            <tr><th>Name</th><th>Firma</th><th>Kampagne</th><th>Quelle</th><th>Status</th><th>Vernetzt</th><th>Letzte Nachricht</th></tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className="hover:bg-slate-50">
                <td>
                  <Link href={`/leads/${l.id}`} className="font-medium text-[#0f3d5c] underline">{l.firstName} {l.lastName}</Link>
                  {!l.hasPhoto && <span className="ml-1 text-xs text-slate-400">(kein Foto)</span>}
                  <div className="text-xs text-slate-500">{l.headline}</div>
                </td>
                <td>{l.company}</td>
                <td>{l.campaignId ? campName.get(l.campaignId) : "–"}</td>
                <td className="text-xs">{SOURCE_LABEL[l.source]}</td>
                <td><StatusBadge status={l.status} /></td>
                <td className="whitespace-nowrap">{fmtDate(l.connectedAt)}</td>
                <td className="whitespace-nowrap">{fmtDate(l.message2At ?? l.message1At)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="py-6 text-center text-slate-500">Keine Leads gefunden.</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="mt-3 flex items-center gap-3 text-sm">
          {page > 1 && <Link className="underline" href={link(page - 1)}>← Zurück</Link>}
          <span>Seite {page} von {pages}</span>
          {page < pages && <Link className="underline" href={link(page + 1)}>Weiter →</Link>}
        </div>
      )}
    </div>
  );
}
