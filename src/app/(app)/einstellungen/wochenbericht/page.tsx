import Link from "next/link";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { buildWeeklyReport, REPORT_ROWS } from "@/engine/weekly";
import { fmtDate, fmtDateTime } from "@/lib/format";

/** Vorschau des Wochenberichts (so sieht die Mail aus) */
export default async function WeeklyPreviewPage() {
  const user = await requireUser();
  const r = await buildWeeklyReport(user.id, new Date());
  return (
    <div className="max-w-3xl space-y-4">
      <nav className="text-sm text-slate-500"><Link href="/einstellungen#wochenbericht" className="font-semibold text-brand">Einstellungen</Link> › Wochenbericht</nav>
      <div className={`card flex items-center gap-3 ${r.clean ? "border-emerald-200" : "border-amber-300"}`}>
        {r.clean ? <CheckCircle2 className="text-emerald-600" /> : <AlertTriangle className="text-amber-600" />}
        <div>
          <h1 className="h1 mb-0">{r.clean ? "Alles sauber durchgelaufen" : "Bitte ansehen"}</h1>
          <p className="text-sm text-slate-500">{fmtDate(r.from)} bis {fmtDate(r.to)}, Vergleich mit den 7 Tagen davor</p>
        </div>
      </div>
      {r.accounts.map((a) => (
        <section key={a.id} className="card space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{a.name}</h2>
            <span className={`pill ${a.clean ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{a.clean ? "sauber" : "ansehen"}</span>
            {a.paused && <span className="pill bg-amber-100 text-amber-800">pausiert{a.pausedUntil && ` bis ${fmtDateTime(a.pausedUntil)}`}</span>}
          </div>
          <p className="text-sm text-slate-600">Läufe: {a.runs.fertig} fertig, {a.runs.abgebrochen} abgebrochen, {a.runs.uebersprungen} übersprungen · offene Einladungen: {a.openInvites}</p>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-slate-500"><th className="py-1 font-medium">Aktion</th><th className="font-medium">7 Tage</th><th className="font-medium">Vorwoche</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {[...REPORT_ROWS.map(([act, label]) => [label, a.counts[act]] as const), ["Neu vernetzt", a.connected] as const].map(([label, v]) => (
                <tr key={label}>
                  <td className="py-1">{label}</td>
                  <td className="font-semibold">{v.now}{v.now !== v.before && <span className={`ml-1 text-xs ${v.now > v.before ? "text-emerald-700" : "text-slate-500"}`}>{v.now > v.before ? "▲" : "▼"}</span>}</td>
                  <td className="text-slate-500">{v.before}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {a.problems.length > 0 && (
            <div>
              <p className="label">Warnungen und Fehler</p>
              <ul className="space-y-1 text-sm">
                {a.problems.map((p, i) => <li key={i}><span className="text-slate-500">{fmtDateTime(p.at)}</span> <span className={p.level === "fehler" ? "text-red-700" : "text-amber-700"}>{p.action}</span>{p.detail && `: ${p.detail}`}</li>)}
              </ul>
            </div>
          )}
        </section>
      ))}
      <details className="card">
        <summary className="cursor-pointer text-sm font-semibold">So sieht die Mail aus (Text)</summary>
        <pre className="mt-3 whitespace-pre-wrap text-xs">{r.text}</pre>
      </details>
    </div>
  );
}
