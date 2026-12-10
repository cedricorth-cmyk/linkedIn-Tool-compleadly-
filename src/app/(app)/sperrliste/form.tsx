"use client";

import { useActionState } from "react";
import { addBlock } from "../actions";

export function BlockForm({ accountId }: { accountId: number }) {
  const [state, action, pending] = useActionState(addBlock.bind(null, accountId), undefined);
  return (
    <form action={action} className="card grid gap-3 md:grid-cols-[2fr_1fr_1fr_auto] md:items-end">
      <div>
        <label className="label" htmlFor="profileUrl">LinkedIn-Profiladresse</label>
        <input className="input" id="profileUrl" name="profileUrl" required placeholder="https://www.linkedin.com/in/…" />
      </div>
      <div>
        <label className="label" htmlFor="name">Name</label>
        <input className="input" id="name" name="name" />
      </div>
      <div>
        <label className="label" htmlFor="reason">Grund</label>
        <input className="input" id="reason" name="reason" required defaultValue="Widerspruch" />
      </div>
      <button className="btn-primary" disabled={pending}>Hinzufügen</button>
      {state?.error && <p className="text-sm text-red-600 md:col-span-4">{state.error}</p>}
      {state?.ok && <p className="text-sm text-emerald-700 md:col-span-4">{state.ok}</p>}
    </form>
  );
}
