"use client";

import { useActionState } from "react";
import type { LinkedinAccount } from "@/db/schema";
import { saveAccount } from "../actions";

export function AccountForm({ account }: { account: LinkedinAccount }) {
  const [state, action, pending] = useActionState(saveAccount.bind(null, account.id), undefined);
  const l = account.limits;
  const fields: [keyof typeof l, string][] = [
    ["invitesPerDay", "Einladungen pro Tag"],
    ["visitsPerDay", "Profilbesuche pro Tag"],
    ["messagesPerDay", "Nachrichten pro Tag"],
    ["rampPerWeek", "Steigerung pro Woche (+)"],
  ];
  return (
    <form action={action} className="card space-y-4">
      <div>
        <label className="label" htmlFor="name">Kontoname</label>
        <input className="input" id="name" name="name" defaultValue={account.name} required />
      </div>
      <div>
        <p className="label">Tageslimits für dieses Konto (gelten über alle Kampagnen)</p>
        <div className="grid gap-3 md:grid-cols-4">
          {fields.map(([k, label]) => (
            <div key={k}>
              <label className="label" htmlFor={k}>{label}</label>
              <input className="input" id={k} name={k} type="number" min={0} defaultValue={l[k]} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">Bewusst niedriger als heute in CompLeadly. Nach stabilen Wochen langsam erhöhen.</p>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>Speichern</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
