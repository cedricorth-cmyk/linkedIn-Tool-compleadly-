"use client";

import { useActionState, useState } from "react";
import { sendReply } from "../actions";

/** Antwort schreiben, zweistufig senden (erst „Senden“, dann bestätigen) */
export function ReplyBox({ leadId, name, live }: { leadId: number; name: string; live: boolean }) {
  const [state, action, pending] = useActionState(sendReply.bind(null, leadId), undefined);
  const [text, setText] = useState("");
  const [armed, setArmed] = useState(false);
  const [lastOk, setLastOk] = useState<string | undefined>(undefined);
  // Nach erfolgreichem Senden Feld leeren
  if (state?.ok && state.ok !== lastOk) { setLastOk(state.ok); setText(""); setArmed(false); }
  return (
    <form action={action} className="space-y-2 border-t border-slate-100 pt-3">
      <textarea className="input min-h-24" name="text" value={text} onChange={(e) => { setText(e.target.value); setArmed(false); }}
        placeholder={`Antwort an ${name} …`} maxLength={8000} />
      <div className="flex flex-wrap items-center gap-2">
        {!armed
          ? <button type="button" className="btn-primary" disabled={!text.trim()} onClick={() => setArmed(true)}>Senden</button>
          : <>
            <span className="text-sm">{live ? `Wirklich auf LinkedIn an ${name} senden?` : "Senden (Simulation, geht nicht an LinkedIn)?"}</span>
            <button className="btn-primary" disabled={pending}>{pending ? "Sende …" : "Ja, senden"}</button>
            <button type="button" className="btn-secondary" onClick={() => setArmed(false)}>Abbrechen</button>
          </>}
        <span className="ml-auto text-xs text-slate-400">{text.length} Zeichen</span>
      </div>
      {state?.ok && <p className="text-sm text-emerald-700">{state.ok}</p>}
      {state?.error && <p className="text-sm text-red-600">{state.error}</p>}
    </form>
  );
}
