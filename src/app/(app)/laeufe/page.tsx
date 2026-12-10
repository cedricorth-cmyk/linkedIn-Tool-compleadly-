import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { fmtDateTime } from "@/lib/format";

const { runs, campaigns } = schema;

const STATUS: Record<string, [string, string]> = {
  geplant: ["Geplant", "bg-slate-100 text-slate-700"],
  laeuft: ["Läuft", "bg-sky-100 text-sky-800"],
  fertig: ["Fertig", "bg-emerald-100 text-emerald-800"],
  abgebrochen: ["Abgebrochen", "bg-red-100 text-red-800"],
  uebersprungen: ["Übersprungen", "bg-amber-100 text-amber-800"],
};

const LABEL: Record<string, string> = {
  profilbesucherEingeladen: "Profilbesucher eingeladen", besucht: "Besucht", gefolgt: "Gefolgt", eingeladen: "Eingeladen",
  zurueckgezogen: "Zurückgezogen", nachricht1: "Nachricht 1", nachricht2: "Nachricht 2", uebersprungen: "Übersprungen",
  neueVernetzungen: "Neue Vernetzungen",
};

export default async function RunsPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const rows = await db.select({ r: runs, name: campaigns.name }).from(runs)
    .innerJoin(campaigns, eq(runs.campaignId, campaigns.id))
    .where(eq(runs.accountId, account.id)).orderBy(desc(runs.id)).limit(100);

  return (
    <div>
      <h1 className="h1">Läufe</h1>
      <p className="mb-4 text-sm text-slate-600">
        Jede aktive Kampagne läuft an ihren Wochentagen einmal, zu einer zufälligen Zeit im Zeitfenster.
        Die Seite zeigt den Stand beim Laden. Zum Aktualisieren neu laden.
      </p>
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Geplant</th><th>Kampagne</th><th>Status</th><th>Ergebnis</th></tr></thead>
          <tbody>
            {rows.map(({ r, name }) => {
              const [label, cls] = STATUS[r.status];
              return (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">
                    {fmtDateTime(r.plannedAt)}
                    {r.manual && <span className="ml-1 text-xs text-slate-500">(von Hand)</span>}
                  </td>
                  <td>{name}</td>
                  <td><span className={`rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span></td>
                  <td className="text-slate-600">
                    {r.summary && Object.entries(r.summary).filter(([, v]) => v).map(([k, v]) => `${LABEL[k] ?? k}: ${v}`).join(" · ")}
                    {r.error && <div className="text-xs text-red-700">{r.error}</div>}
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-slate-500">Noch keine Läufe.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
