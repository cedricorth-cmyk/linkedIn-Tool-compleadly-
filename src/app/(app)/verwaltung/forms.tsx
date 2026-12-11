"use client";

import { useActionState } from "react";
import { createUser, resetPassword } from "../actions";

export function NewUserForm() {
  const [state, action, pending] = useActionState(createUser, undefined);
  return (
    <form action={action} className="card grid gap-3 md:grid-cols-2">
      <h2 className="font-semibold md:col-span-2">Neuen Nutzer mit LinkedIn-Konto anlegen</h2>
      <div><label className="label" htmlFor="n-name">Name</label><input className="input" id="n-name" name="name" required /></div>
      <div><label className="label" htmlFor="n-email">E-Mail (Login)</label><input className="input" id="n-email" name="email" type="email" required /></div>
      <div><label className="label" htmlFor="n-pw">Start-Passwort (mind. 10 Zeichen)</label><input className="input" id="n-pw" name="password" type="text" autoComplete="off" required /></div>
      <div><label className="label" htmlFor="n-acc">Name des LinkedIn-Kontos</label><input className="input" id="n-acc" name="accountName" required /></div>
      <div><label className="label" htmlFor="n-sender">Absendername unter Nachrichten</label><input className="input" id="n-sender" name="senderName" /></div>
      <div className="flex items-end gap-3">
        <button className="btn-primary" disabled={pending}>Anlegen</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}

export function ResetPasswordForm({ userId }: { userId: number }) {
  const [state, action, pending] = useActionState(resetPassword.bind(null, userId), undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input className="input w-48" name="password" type="text" placeholder="Neues Passwort" autoComplete="off" />
      <button className="btn-secondary" disabled={pending}>Setzen</button>
      {state?.ok && <span className="text-xs text-emerald-700">{state.ok}</span>}
      {state?.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}
