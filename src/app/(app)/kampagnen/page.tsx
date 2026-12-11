import Link from "next/link";
import { autoLimit } from "@/lib/auto-limits";
import { DEFAULT_WITHDRAW_PER_DAY, todaysLimits } from "@/engine/limits";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import { CalendarDays, FlaskConical, Pencil, Play, Plus, Power, Send } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { WEEKDAYS } from "@/lib/defaults";
import { fmtDate, fmtRelative } from "@/lib/format";
import { startOfBerlinDay } from "@/engine/time";
import { createCampaign, dryRunCampaign, startRunNow, toggleCampaign } from "../actions";

const { campaigns, leads, logEntries } = schema;
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export default async function CampaignsPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const since = startOfBerlinDay(new Date());
  const [rows, counts, today, last] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({
      id: leads.campaignId, n: count(),
      invited: sql<number>`count(*) filter (where ${leads.invitedAt} is not null)::int`,
      accepted: sql<number>`count(*) filter (where ${leads.invitedAt} is not null and ${leads.connectedAt} is not null)::int`,
      messaged: sql<number>`count(*) filter (where ${leads.message1At} is not null)::int`,
      replied: sql<number>`count(*) filter (where ${leads.message1At} is not null and ${leads.repliedAt} is not null)::int`,
    }).from(leads).where(eq(leads.accountId, account.id)).groupBy(leads.campaignId),
    db.select({ id: logEntries.campaignId, n: count() }).from(logEntries)
      .where(and(eq(logEntries.accountId, account.id), gte(logEntries.createdAt, since), sql`${logEntries.kind} is not null`)).groupBy(logEntries.campaignId),
    db.select({ id: logEntries.campaignId, at: sql<Date>`max(${logEntries.createdAt})` }).from(logEntries)
      .where(eq(logEntries.accountId, account.id)).groupBy(logEntries.campaignId).orderBy(desc(sql`max(${logEntries.createdAt})`)),
  ]);
  const stats = new Map(counts.map((c) => [c.id, c]));
  const done = new Map(today.map((t) => [t.id, t.n]));
  const lastAt = new Map(last.map((l) => [l.id, new Date(l.at)]));
  const todayLimits = todaysLimits(account.limits, account.rampStartedAt, new Date());
  const withdrawPerDay = account.limits.withdrawPerDay ?? DEFAULT_WITHDRAW_PER_DAY;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}\u00a0%` : "–");

  return (
    <div className="card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h1 className="h1">Meine Kampagnen</h1>
        <Link href="/kampagnen/kalender" className="btn-secondary"><CalendarDays size={16} /> Kalender</Link>
      </div>
      <p className="sub">Eine Kampagne ist eine automatische Abfolge von Schritten (Besuchen, Vernetzen, Nachrichten) für eine Zielgruppe.</p>

      <form action={createCampaign.bind(null, account.id)} className="mb-5 flex flex-wrap items-end gap-2">
        <div>
          <label className="label" htmlFor="name">Neue Kampagne</label>
          <input className="input w-60" id="name" name="name" placeholder="Name, z. B. Logistik" required />
        </div>
        <div>
          <label className="label" htmlFor="copyFrom">Einstellungen</label>
          <select className="input w-56" id="copyFrom" name="copyFrom" defaultValue="">
            <option value="">Standardwerte</option>
            {rows.map((c) => <option key={c.id} value={c.id}>wie {c.name}</option>)}
          </select>
        </div>
        <button className="btn-primary"><Plus size={16} /> Neue Kampagne</button>
        <span className="text-xs text-slate-500">Startet gestoppt und ohne Texte.</span>
      </form>

      <p className="mb-2 text-xs text-slate-500">{rows.length} Kampagnen</p>
      <div className="overflow-x-auto">
        <table className="table min-w-[860px]">
          <thead>
            <tr><th className="w-12" /><th>Name</th><th>Status</th><th>Tagesfortschritt</th><th>Quoten</th><th>Letzte Aktivität</th><th className="text-right">Aktionen</th></tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const k = stats.get(c.id);
              const s = c.settings;
              const lim = (fn: string, manual: number) => autoLimit(fn, s, todayLimits, withdrawPerDay) ?? manual;
              const plan = s.visitorInvites.max + lim("besuchen", s.visitFollow.max) + lim("einladen", s.invites.max) + lim("zurueckziehen", s.withdraw.max)
                + lim("nachricht1", s.message1.max) + lim("nachricht2", s.message2.max) + (s.inmail?.max ?? 0);
              const progress = Math.min(100, Math.round(((done.get(c.id) ?? 0) / Math.max(1, plan)) * 100));
              const at = lastAt.get(c.id);
              return (
                <tr key={c.id}>
                  <td><span className="grid size-10 place-items-center rounded-lg bg-brand-soft text-brand"><Send size={18} /></span></td>
                  <td>
                    <Link href={`/kampagnen/${c.id}`} className="font-bold !text-slate-800 hover:underline">{c.name}</Link>
                    <p className="text-xs text-slate-500">{k?.n ?? 0} Leads · erstellt {fmtDate(c.createdAt)}</p>
                    <div className="mt-1 flex gap-0.5">
                      {ORDER.map((d) => (
                        <span key={d} className={`rounded px-1 text-[10px] ${c.weekdays.includes(d) ? "bg-navy text-white" : "bg-slate-100 text-slate-400"}`}>{WEEKDAYS[d]}</span>
                      ))}
                    </div>
                    {(c.searchUrls.length === 0 || c.searchExhaustedAt) && <Link href={`/kampagnen/${c.id}/besuchen`} className="mt-1 block text-xs !text-amber-700 underline">{c.searchExhaustedAt ? "Zielgruppe ausgeschöpft, neue Suchlinks eintragen" : "Keine Zielgruppe gewählt"}</Link>}
                  </td>
                  <td>
                    <span className={`pill ${c.active ? "bg-brand-soft text-brand" : "bg-slate-100 text-slate-500"}`}>
                      <span className={`size-1.5 rounded-full ${c.active ? "bg-brand" : "bg-slate-400"}`} />{c.active ? "Geplant" : "Gestoppt"}
                    </span>
                  </td>
                  <td>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-28 rounded-full bg-slate-200"><div className={`h-1.5 rounded-full ${progress >= 100 ? "bg-ok" : "bg-brand"}`} style={{ width: `${progress}%` }} /></div>
                      <span className="text-xs font-semibold">{progress}&nbsp;%</span>
                    </div>
                  </td>
                  <td className="text-xs text-slate-600">
                    Annahme <strong>{pct(k?.accepted ?? 0, k?.invited ?? 0)}</strong><br />Antwort <strong>{pct(k?.replied ?? 0, k?.messaged ?? 0)}</strong>
                  </td>
                  <td className="text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold"><CalendarDays size={13} /> {at ? fmtDate(at) : "–"}</span>
                    {at && <p className="text-slate-500">{fmtRelative(at)}</p>}
                  </td>
                  <td>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Link href={`/kampagnen/${c.id}`} className="btn-secondary py-1.5"><Pencil size={14} /> Bearbeiten</Link>
                      <form action={dryRunCampaign.bind(null, c.id)}>
                        <button className="btn-secondary py-1.5" title="Zeigt, was ein Lauf jetzt tun würde. Sendet nichts."><FlaskConical size={14} /> Probelauf</button>
                      </form>
                      {!account.paused && (
                        <form action={startRunNow.bind(null, c.id)}>
                          <button className="btn-secondary py-1.5" title="Startet einen Lauf sofort, unabhängig vom Wochentag"><Play size={14} /> Jetzt laufen lassen</button>
                        </form>
                      )}
                      <form action={toggleCampaign.bind(null, c.id)}>
                        <button className={c.active ? "btn-danger py-1.5" : "btn-go py-1.5"}><Power size={14} /> {c.active ? "Stoppen" : "Aktivieren"}</button>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-slate-500">Noch keine Kampagne angelegt.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
