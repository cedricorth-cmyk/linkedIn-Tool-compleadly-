"use client";

import Link from "next/link";
import { useActionState } from "react";
import { resetWithToken } from "./actions";

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetWithToken, undefined);
  if (state?.ok) return <p className="text-sm">{state.msg} <Link href="/login" className="underline">Zur Anmeldung</Link></p>;
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      <div>
        <label className="label" htmlFor="password">Neues Passwort (mind. 10 Zeichen)</label>
        <input className="input" id="password" name="password" type="password" autoComplete="new-password" required />
      </div>
      <button className="btn-primary w-full justify-center" disabled={pending}>Speichern</button>
      {state?.msg && <p className="text-sm text-red-600">{state.msg}</p>}
    </form>
  );
}
