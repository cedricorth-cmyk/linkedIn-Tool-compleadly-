"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestReset } from "./actions";

export default function ForgotPage() {
  const [msg, action, pending] = useActionState(requestReset, undefined);
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-3">
        <h1 className="h1">Passwort vergessen</h1>
        <form action={action} className="space-y-3">
          <div>
            <label className="label" htmlFor="email">E-Mail</label>
            <input className="input" id="email" name="email" type="email" required />
          </div>
          <button className="btn-primary w-full justify-center" disabled={pending}>Link anfordern</button>
        </form>
        {msg && <p className="text-sm text-slate-700">{msg}</p>}
        <Link href="/login" className="text-sm underline">Zurück zur Anmeldung</Link>
      </div>
    </main>
  );
}
