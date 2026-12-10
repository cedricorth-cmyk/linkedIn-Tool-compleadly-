import Link from "next/link";
import { count, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { WEEKDAYS } from "@/lib/defaults";
import { toggleCampaign } from "../actions";

const { campaigns, leads } = schema;
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export default async function CampaignsPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const [rows, counts] = await Promise.all([
    db.select().from(campaigns).where(eq(campaigns.accountId, account.id)).orderBy(campaigns.id),
    db.select({ id: leads.campaignId, n: count() }).from(leads).where(eq(leads.accountId, account.id)).groupBy(leads.campaignId),
  ]);
  const leadCount = new Map(counts.map((c) => [c.id, c.n]));

  return (
    <div>
      <h1 className="h1">Kampagnen</h1>
      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((c) => (
          <div key={c.id} className="card space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <Link href={`/kampagnen/${c.id}`} className="text-lg font-semibold text-[#0f3d5c] underline">{c.name}</Link>
                <p className="text-sm text-slate-500">{leadCount.get(c.id) ?? 0} Leads</p>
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
            <ul className="text-sm text-slate-600">
              <li>Profilbesucher einladen: bis {c.settings.visitorInvites.max}</li>
              <li>Besuchen und folgen: {c.settings.visitFollow.min}–{c.settings.visitFollow.max}</li>
              <li>Einladungen: {c.settings.invites.min}–{c.settings.invites.max}</li>
              <li>Zurückziehen: bis {c.settings.withdraw.max}, älter als {c.settings.withdraw.olderThanDays} Tage</li>
              <li>Nachricht 1: bis {c.settings.message1.max} · Nachricht 2: bis {c.settings.message2.max}</li>
            </ul>
            <div className="flex gap-2">
              <Link href={`/kampagnen/${c.id}`} className="btn-secondary">Bearbeiten</Link>
              <form action={toggleCampaign.bind(null, c.id)}>
                <button className="btn-secondary">{c.active ? "Stoppen" : "Aktivieren"}</button>
              </form>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
