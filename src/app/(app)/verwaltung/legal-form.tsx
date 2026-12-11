"use client";

import { useActionState } from "react";
import { saveLegal } from "../actions";

export function LegalForm({ kind, text }: { kind: "impressum" | "datenschutz"; text: string }) {
  const [state, action, pending] = useActionState(saveLegal.bind(null, kind), undefined);
  const open = text.includes("[");
  return (
    <form action={action} className="space-y-2">
      <textarea className="input min-h-64 font-mono text-xs" name="text" defaultValue={text} />
      <div className="flex items-center gap-3">
        <button className="btn-secondary" disabled={pending}>Speichern</button>
        {open && <span className="text-xs text-amber-700">Enthält noch Platzhalter in [eckigen Klammern].</span>}
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
