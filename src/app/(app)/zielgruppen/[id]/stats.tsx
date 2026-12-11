import Link from "next/link";
import { and, count, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { StatusBadge } from "@/components/badges";

const { leads } = schema;

type Camp = { id: number; name: string; searchIndex: number; searchExhaustedAt: Date | null };

/** Stand der Zielgruppe wie in CompLeadly: verarbeitet, kontaktiert, übrig, warum übersprungen, Verlauf */
export async function AudienceStats({ camps, links }: { camps: Camp[]; links: number }) {
  if (camps.length === 0) return null;
  const ids = camps.map((c) => c.id);
  const inAud = inArray(leads.campaignId, ids);
  const [byStatus, reasons, recent, searches] = await Promise.all([
    db.select({ status: leads.status, skipped: sql<boolean>`${leads.skipReason} is not null`, n: count() }).from(leads).where(inAud)
      .groupBy(leads.status, sql`${leads.skipReason} is not null`),
    db.select({ reason: leads.skipReason, n: count() }).from(leads).where(and(inAud, isNotNull(leads.skipReason)))
      .groupBy(leads.skipReason).orderBy(desc(count())).limit(12),
    db.select().from(leads).where(inAud).orderBy(desc(leads.createdAt), desc(leads.id)).limit(15),
    db.select({ id: schema.logEntries.id, at: schema.logEntries.createdAt, detail: schema.logEntries.detail }).from(schema.logEntries)
      .where(and(inArray(schema.logEntries.campaignId, ids), eq(schema.logEntries.action, "Suche"))).orderBy(desc(schema.logEntries.createdAt)).limit(8),
  ]);
  const sum = (f: (r: (typeof byStatus)[number]) => boolean) => byStatus.filter(f).reduce((a, r) => a + r.n, 0);
  const total = sum(() => true);
  const skipped = sum((r) => r.skipped);
  const open = sum((r) => r.status === "neu" && !r.skipped);
  const contacted = sum((r) => ["eingeladen", "zurueckgezogen", "vernetzt", "nachricht1", "nachricht2", "geantwortet", "inmail"].includes(r.status));
  const connected = sum((r) => ["vernetzt", "nachricht1", "nachricht2", "geantwortet"].includes(r.status));
  const replied = sum((r) => r.status === "geantwortet");
  const tiles: [string, number, string][] = [
    ["Gefunden", total, "Personen aus den Suchlinks"],
    ["Noch offen", open, "warten auf den Besuch"],
    ["Kontaktiert", contacted, "eingeladen oder InMail"],
    ["Vernetzt", connected, contacted ? `${Math.round((connected / contacted) * 100)} % Annahme` : "–"],
    ["Antworten", replied, connected ? `${Math.round((replied / connected) * 100)} % der Vernetzten` : "–"],
    ["Übersprungen", skipped, "siehe unten"],
  ];
  return (
    <>
      <section className="card space-y-3">
        <h2 className="font-semibold">Stand</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {tiles.map(([l, n, h]) => (
            <div key={l} className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs uppercase tracking-wide text-slate-500">{l}</p>
              <p className="text-2xl font-semibold">{n}</p>
              <p className="text-xs text-slate-500">{h}</p>
            </div>
          ))}
        </div>
        <ul className="space-y-1 text-sm">
          {camps.map((c) => (
            <li key={c.id}>
              <Link href={`/kampagnen/${c.id}/besuchen`}>{c.name}</Link>:{" "}
              {c.searchExhaustedAt
                ? <span className="text-amber-700">alle Suchlinks durch seit {fmtDate(c.searchExhaustedAt)}</span>
                : <span className="text-slate-600">Suchlink {Math.min(c.searchIndex + 1, links)} von {links} in Arbeit</span>}
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Letzte Suchen</h2>
        <p className="text-xs text-slate-500">Was die Suche zuletzt geliefert hat: Treffer, davon neu, schon bekannt oder auf der Sperrliste (z. B. aus CompLeadly).</p>
        {searches.length === 0 && <p className="text-sm text-slate-500">Noch keine Suche gelaufen.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {searches.map((x) => (
            <li key={x.id} className="py-1.5"><span className="text-xs text-slate-500">{fmtDateTime(x.at)}</span><br />{x.detail}</li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <h2 className="font-semibold">Warum übersprungen</h2>
        {reasons.length === 0 && <p className="text-sm text-slate-500">Bisher niemand übersprungen.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {reasons.map((r) => (
            <li key={r.reason} className="flex items-center gap-3 py-1.5">
              <span className="flex-1">{r.reason}</span>
              <span className="w-24 rounded-full bg-slate-100"><span className="block h-1.5 rounded-full bg-brand" style={{ width: `${Math.max(4, (r.n / skipped) * 100)}%` }} /></span>
              <span className="w-8 text-right font-medium">{r.n}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Zuletzt gefunden</h2>
          {camps.length === 1 && <Link href={`/leads?kampagne=${camps[0].id}`} className="text-sm">Alle Leads</Link>}
        </div>
        {recent.length === 0 && <p className="text-sm text-slate-500">Noch niemand gefunden.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {recent.map((l) => (
            <li key={l.id} className="flex items-center gap-2 py-1.5">
              <Link href={`/leads/${l.id}`} className="min-w-0 flex-1 truncate">{l.firstName} {l.lastName}<span className="text-slate-500">{l.headline && ` · ${l.headline}`}</span></Link>
              {l.skipReason ? <span className="text-xs text-slate-500">übersprungen</span> : <StatusBadge status={l.status} />}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
