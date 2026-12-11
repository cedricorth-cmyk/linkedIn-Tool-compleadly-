"use client";

import { useActionState, useState } from "react";
import { salutation } from "@/lib/salutation";
import { saveLeadDetails } from "../../actions";

type L = { id: number; firstName: string; lastName: string; gender: "m" | "w" | null; salutationOverride: string | null; note: string };

/** Geschlecht, Anrede und Notiz wie im Lead-Detail von CompLeadly, mit Live-Vorschau der Anrede */
export function LeadDetailsForm({ lead }: { lead: L }) {
  const [state, action, pending] = useActionState(saveLeadDetails.bind(null, lead.id), undefined);
  const [gender, setGender] = useState<"m" | "w" | null>(lead.gender);
  const [override, setOverride] = useState(lead.salutationOverride ?? "");
  const auto = salutation({ firstName: lead.firstName, lastName: lead.lastName, gender });
  const shown = salutation({ firstName: lead.firstName, lastName: lead.lastName, gender, salutationOverride: override });
  return (
    <form action={action} className="card space-y-3">
      <p className="font-semibold">Anrede und Notiz</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="gender">Geschlecht</label>
          <select className="input" id="gender" name="gender" value={gender ?? ""} onChange={(e) => setGender(e.target.value === "m" || e.target.value === "w" ? e.target.value : null)}>
            <option value="">Unsicher (nicht raten)</option>
            <option value="m">Männlich (Herr)</option>
            <option value="w">Weiblich (Frau)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="salutationOverride">Eigene Anrede (optional)</label>
          <input className="input" id="salutationOverride" name="salutationOverride" maxLength={120} value={override}
            onChange={(e) => setOverride(e.target.value)} placeholder={`automatisch: ${auto}`} />
        </div>
      </div>
      <p className="rounded-md bg-slate-50 px-3 py-2 text-sm">So beginnt die Nachricht: <strong>Hallo {shown},</strong></p>
      <div>
        <label className="label" htmlFor="note">Notiz</label>
        <textarea className="input min-h-24" id="note" name="note" maxLength={4000} defaultValue={lead.note} placeholder="Nur für dich, wird nie verschickt" />
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : "Speichern"}</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
