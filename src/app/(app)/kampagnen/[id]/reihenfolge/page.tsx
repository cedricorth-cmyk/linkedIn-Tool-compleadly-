import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDown, ArrowUp, ListOrdered, Plus, RotateCcw, X } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { ownCampaign } from "@/lib/access";
import { campaignFunction } from "@/lib/campaign-functions";
import { DEFAULT_ORDER, MAX_STEPS, stepOrder } from "@/lib/step-order";
import { editStepOrder } from "../../../actions";

/** Reihenfolge der Schritte je Lauf, wie die frei sortierbare Funktionsliste in CompLeadly */
export default async function StepOrderPage({ params }: PageProps<"/kampagnen/[id]/reihenfolge">) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = await ownCampaign(user.id, Number(id)).catch(() => null);
  if (!campaign) notFound();
  const order = stepOrder(campaign.settings);
  const act = editStepOrder.bind(null, campaign.id);
  const seen = new Map<string, number>();
  const missing = DEFAULT_ORDER.filter((k) => !order.includes(k));

  return (
    <div className="max-w-3xl space-y-4">
      <nav className="text-sm text-slate-500">
        <Link href="/kampagnen" className="font-semibold text-brand">Kampagnen</Link> › <Link href={`/kampagnen/${campaign.id}`} className="font-semibold text-brand">{campaign.name}</Link> › Reihenfolge
      </nav>
      <div className="flex items-center gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-brand-soft text-brand"><ListOrdered size={20} /></span>
        <h1 className="h1 mb-0">Reihenfolge der Schritte</h1>
      </div>
      <p className="text-sm text-slate-600">
        So arbeitet ein Lauf die Funktionen ab, von oben nach unten. Eine Funktion kann mehrmals vorkommen, zum Beispiel „Zurückziehen“ am Anfang und am Ende.
        Ein weiterer Durchgang nutzt dieselben Einstellungen und holt nur nach, was der erste nicht geschafft hat: Das Limit gilt für alle Durchgänge zusammen.
      </p>
      <section className="card overflow-hidden p-0">
        <ol>
          {order.map((key, i) => {
            const f = campaignFunction(key)!;
            const n = (seen.get(key) ?? 0) + 1;
            seen.set(key, n);
            return (
              <li key={`${key}-${i}`} className="flex items-center gap-3 border-b border-slate-100 px-4 py-2.5 last:border-b-0">
                <span className="w-6 text-right text-sm font-semibold text-slate-400">{i + 1}.</span>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-emerald-600"><f.Icon size={16} /></span>
                <Link href={`/kampagnen/${campaign.id}/${key}`} className="min-w-0 flex-1 truncate font-medium !text-slate-800">
                  {f.name}{n > 1 && <span className="ml-1.5 text-xs font-normal text-slate-500">({n}. Durchgang)</span>}
                </Link>
                <form action={act} className="flex gap-1">
                  <input type="hidden" name="index" value={i} />
                  <button name="op" value="up" disabled={i === 0} className="btn-secondary px-2 disabled:opacity-30" aria-label="Nach oben"><ArrowUp size={15} /></button>
                  <button name="op" value="down" disabled={i === order.length - 1} className="btn-secondary px-2 disabled:opacity-30" aria-label="Nach unten"><ArrowDown size={15} /></button>
                  <button name="op" value="remove" disabled={order.length <= 1} className="btn-secondary px-2 !text-red-700 disabled:opacity-30" aria-label="Entfernen"><X size={15} /></button>
                </form>
              </li>
            );
          })}
        </ol>
      </section>
      {missing.length > 0 && (
        <p className="text-sm text-amber-700">Nicht in der Liste und damit nie ausgeführt: {missing.map((k) => campaignFunction(k)!.name).join(", ")}.</p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {order.length < MAX_STEPS && (
          <form action={act} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="op" value="add" />
            <div>
              <label className="label" htmlFor="fn">Funktion hinzufügen</label>
              <select className="input w-64" id="fn" name="fn">
                {DEFAULT_ORDER.map((k) => <option key={k} value={k}>{campaignFunction(k)!.name}</option>)}
              </select>
            </div>
            <button className="btn-primary"><Plus size={16} /> Hinzufügen</button>
          </form>
        )}
        <form action={act}>
          <input type="hidden" name="op" value="reset" />
          <button className="btn-secondary"><RotateCcw size={15} /> Standard</button>
        </form>
      </div>
      <p className="text-xs text-slate-500">Ob eine Funktion etwas tut, stellst du auf ihrer Seite ein (0 = aus). Vor der ersten Nachricht gleicht der Lauf immer die angenommenen Einladungen ab.</p>
    </div>
  );
}
