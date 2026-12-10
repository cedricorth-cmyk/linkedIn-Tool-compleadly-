import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { fmtDateTime } from "@/lib/format";
import { RUN_STATUS, SUMMARY_LABEL } from "@/lib/run-labels";
import { dryRunCampaign } from "../../actions";

export default async function RunPage({ params }: PageProps<"/laeufe/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const [row] = await db.select({ r: schema.runs, name: schema.campaigns.name }).from(schema.runs)
    .innerJoin(schema.campaigns, eq(schema.runs.campaignId, schema.campaigns.id))
    .innerJoin(schema.linkedinAccounts, eq(schema.runs.accountId, schema.linkedinAccounts.id))
    .where(and(eq(schema.runs.id, Number(id)), eq(schema.linkedinAccounts.userId, user.id)));
  if (!row) notFound();
  const { r, name } = row;
  const [label, cls] = RUN_STATUS[r.status];
  const actions = (r.details ?? []).filter((a) => a.action !== "Text");
  const texts = (r.details ?? []).filter((a) => a.action === "Text");

  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/laeufe" className="text-sm underline">← Läufe</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 mb-0">{name}</h1>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>
        <span className="text-sm text-slate-500">{fmtDateTime(r.plannedAt)}</span>
      </div>
      {r.status === "probelauf" && (
        <p className="rounded-md border border-violet-200 bg-violet-50 px-3 py-2 text-sm text-violet-900">
          Probelauf: So würde ein Lauf jetzt aussehen. Es wurde nichts gesendet und nichts gespeichert.
          Im echten Lauf kommen Pausen zwischen den Aktionen dazu. Profilbesucher und neue Suchtreffer fragt der Probelauf bei echtem LinkedIn nicht ab.
        </p>
      )}
      {r.error && <p className="text-sm text-red-700">{r.error}</p>}
      <div className="card">
        <p className="label">Ergebnis</p>
        <p className="text-sm">
          {Object.entries(r.summary ?? {}).filter(([, v]) => v).map(([k, v]) => `${SUMMARY_LABEL[k] ?? k}: ${v}`).join(" · ") || "Keine Aktionen"}
        </p>
      </div>
      {actions.length > 0 && (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Schritt</th><th>Person</th><th>Details</th></tr></thead>
            <tbody>
              {actions.map((a, i) => (
                <tr key={i}><td className="whitespace-nowrap font-medium">{a.step}</td><td>{a.who}</td><td className="text-slate-600">{a.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {texts.length > 0 && (
        <div className="space-y-2">
          <p className="label">Nachrichten im Wortlaut</p>
          {texts.map((t, i) => (
            <div key={i} className="card">
              <p className="text-xs text-slate-500">{t.step} an {t.who}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm">{t.detail}</p>
            </div>
          ))}
        </div>
      )}
      {r.status === "probelauf" && (
        <form action={dryRunCampaign.bind(null, r.campaignId)}>
          <button className="btn-secondary">Probelauf wiederholen</button>
        </form>
      )}
    </div>
  );
}
