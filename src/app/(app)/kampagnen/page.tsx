import Link from "next/link";
import { count, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { WEEKDAYS } from "@/lib/defaults";
import { createCampaign, dryRunCampaign, startRunNow, toggleCampaign } from "../actions";

const { campaigns, leads } = schema;
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export default async function CampaignsPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const [rows, counts] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({
      id: leads.campaignId, n: count(),
      invited: sql<number>`count(*) filter (where ${leads.invitedAt} is not null)::int`,
      accepted: sql<number>`count(*) filter (where ${leads.invitedAt} is not null and ${leads.connectedAt} is not null)::int`,
      messaged: sql<number>`count(*) filter (where ${leads.message1At} is not null)::int`,
      replied: sql<number>`count(*) filter (where ${leads.message1At} is not null and ${leads.repliedAt} is not null)::int`,
    }).from(leads).where(eq(leads.accountId, account.id)).groupBy(leads.campaignId),
  ]);
  const stats = new Map(counts.map((c) => [c.id, c]));
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "–");

  return (
    <div>
      <h1 className="h1">Kampagnen</h1>
      <form action={createCampaign.bind(null, account.id)} className="card mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="name">Neue Kampagne</label>
          <input className="input" id="name" name="name" placeholder="Name, z. B. Logistik" required />
        </div>
        <div>
          <label className="label" htmlFor="copyFrom">Vorlage</label>
          <select className="input" id="copyFrom" name="copyFrom" defaultValue="">
            <option value="">Leer beginnen</option>
            {rows.map((c) => <option key={c.id} value={c.id}>Kopie von {c.name}</option>)}
          </select>
        </div>
        <button className="btn-primary">Anlegen</button>
        <p className="w-full text-xs text-slate-500">Neue Kampagnen starten gestoppt. Erst Texte und Such-URL prüfen, dann aktivieren.</p>
      </form>
      {rows.length === 0 && <p className="text-slate-500">Noch keine Kampagne angelegt.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((c) => (
          <div key={c.id} className="card space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <Link href={`/kampagnen/${c.id}`} className="text-lg font-semibold text-[#0f3d5c] underline">{c.name}</Link>
                <p className="text-sm text-slate-500">{stats.get(c.id)?.n ?? 0} Leads</p>
              </div>
              <span className={`rounded px-2 py-0.5 text-xs font-medium ${c.active ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}`}>
                {c.active ? "Aktiv" : "Gestoppt"}
              </span>
            </div>
            <div className="flex gap-1">
              {ORDER.map((d) => (
                <span key={d} className={`rounded px-1.5 py-0.5 text-xs ${c.weekdays.includes(d) ? "bg-[#0f3d5c] text-white" : "bg-slate-100 text-slate-400"}`}>
                  {WEEKDAYS[d]}
                </span>
              ))}
            </div>
            {(() => {
              const k = stats.get(c.id);
              return (
                <div className="grid grid-cols-2 gap-2 text-center text-sm">
                  <div className="rounded bg-slate-50 p-2">
                    <div className="text-lg font-semibold">{pct(k?.accepted ?? 0, k?.invited ?? 0)}</div>
                    <div className="text-xs text-slate-500">Annahmequote ({k?.accepted ?? 0} von {k?.invited ?? 0})</div>
                  </div>
                  <div className="rounded bg-slate-50 p-2">
                    <div className="text-lg font-semibold">{pct(k?.replied ?? 0, k?.messaged ?? 0)}</div>
                    <div className="text-xs text-slate-500">Antwortquote ({k?.replied ?? 0} von {k?.messaged ?? 0})</div>
                  </div>
                </div>
              );
            })()}
            <ul className="text-sm text-slate-600">
              <li>Profilbesucher einladen: bis {c.settings.visitorInvites.max}</li>
              <li>Besuchen und folgen: {c.settings.visitFollow.min}–{c.settings.visitFollow.max}</li>
              <li>Einladungen: {c.settings.invites.min}–{c.settings.invites.max}</li>
              <li>Zurückziehen: bis {c.settings.withdraw.max}, älter als {c.settings.withdraw.olderThanDays} Tage</li>
              <li>Nachricht 1: bis {c.settings.message1.max} · Nachricht 2: bis {c.settings.message2.max}</li>
              {c.searchUrls.length === 0 && <li className="text-amber-700">Keine Such-URL hinterlegt</li>}
              {c.searchUrls.length > 0 && <li>Suchlinks: {c.searchUrls.length}, aktuell Nr. {Math.min(c.searchIndex + 1, c.searchUrls.length)}</li>}
              {c.searchExhaustedAt && <li className="text-amber-700">Zielgruppe ausgeschöpft, neue Such-URL nötig</li>}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Link href={`/kampagnen/${c.id}`} className="btn-secondary">Bearbeiten</Link>
              <form action={toggleCampaign.bind(null, c.id)}>
                <button className="btn-secondary">{c.active ? "Stoppen" : "Aktivieren"}</button>
              </form>
              <form action={dryRunCampaign.bind(null, c.id)}>
                <button className="btn-secondary" title="Zeigt, was ein Lauf jetzt tun würde. Sendet nichts.">Probelauf</button>
              </form>
              {!account.paused && (
                <form action={startRunNow.bind(null, c.id)}>
                  <button className="btn-secondary" title="Startet einen Lauf sofort, unabhängig vom Wochentag">Jetzt laufen lassen</button>
                </form>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
