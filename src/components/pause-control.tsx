import { pauseAccount, resumeAccount } from "@/app/(app)/actions";
import type { LinkedinAccount } from "@/db/schema";
import { fmtDateTime } from "@/lib/format";

/** Großer Pause-Knopf: stoppt alle Kampagnen des Kontos. */
export function PauseControl({ account }: { account: LinkedinAccount }) {
  if (account.paused) {
    return (
      <div className="card flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50">
        <div>
          <p className="font-semibold text-amber-900">Pausiert</p>
          <p className="text-sm text-amber-800">
            {account.pauseReason ?? "Pausiert"}
            {account.pausedUntil ? `, bis ${fmtDateTime(account.pausedUntil)}` : ", bis zur Fortsetzung"}
          </p>
        </div>
        <form action={resumeAccount.bind(null, account.id)}>
          <button className="btn-primary">Fortsetzen</button>
        </form>
      </div>
    );
  }
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-semibold text-emerald-700">Läuft</p>
        <p className="text-sm text-slate-600">Alle aktiven Kampagnen laufen nach Zeitplan.</p>
      </div>
      <form action={pauseAccount.bind(null, account.id)} className="flex items-center gap-2">
        <select name="hours" className="input w-auto" defaultValue="0" aria-label="Dauer">
          <option value="0">bis ich fortsetze</option>
          <option value="24">24 Std.</option>
          <option value="48">48 Std.</option>
          <option value="72">72 Std.</option>
        </select>
        <button className="btn-danger">Pausieren</button>
      </form>
    </div>
  );
}
