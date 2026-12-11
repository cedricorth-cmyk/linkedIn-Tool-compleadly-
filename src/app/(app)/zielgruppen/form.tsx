"use client";

import { useActionState } from "react";
import { saveAudience } from "../actions";

export function AudienceForm({ accountId, audience, salesNavOk }: {
  accountId: number; audience?: { id: number; name: string; searchUrls: string[]; note: string }; salesNavOk: boolean;
}) {
  const [state, action, pending] = useActionState(saveAudience.bind(null, accountId, audience?.id ?? 0), undefined);
  return (
    <form action={action} className="card space-y-4">
      <div>
        <label className="label" htmlFor="name">Name der Zielgruppe</label>
        <input className="input" id="name" name="name" defaultValue={audience?.name} placeholder="z. B. ICP Nord Maschinenbau (GF, 2. Grad)" required />
      </div>
      <div>
        <label className="label" htmlFor="searchUrls">Suchlinks (einer pro Zeile, werden nacheinander abgearbeitet)</label>
        <textarea className="input min-h-32 font-mono text-xs" id="searchUrls" name="searchUrls" defaultValue={audience?.searchUrls.join("\n")}
          placeholder={"https://www.linkedin.com/search/results/people/?…\nhttps://www.linkedin.com/sales/search/people?…"} />
        <p className="mt-1 text-sm text-slate-500">
          Erlaubt: normale LinkedIn-Personensuche und Sales-Navigator-Suche. In LinkedIn die Suche mit Filtern einstellen und die Adresse aus der Browserzeile kopieren.
          {!salesNavOk && " Sales-Navigator-Links werden nur abgearbeitet, wenn das LinkedIn-Konto Sales Navigator hat, sonst übersprungen."}
          {" "}Personen aus anderen Quellen (z. B. Listen) lädst du per CSV in der Kampagne.
        </p>
      </div>
      <div>
        <label className="label" htmlFor="note">Notiz (optional)</label>
        <input className="input" id="note" name="note" defaultValue={audience?.note} />
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : audience ? "Speichern" : "Zielgruppe anlegen"}</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
