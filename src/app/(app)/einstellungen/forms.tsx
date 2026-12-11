"use client";

import { useActionState } from "react";
import type { LinkedinAccount } from "@/db/schema";
import { changePassword, createClaudeToken, importCompleadly, saveAccount, setLive, type FormState } from "../actions";

function Status({ state }: { state: FormState }) {
  if (state?.ok) return <span className="text-sm text-emerald-700">{state.ok}</span>;
  if (state?.error) return <span className="text-sm text-red-600">{state.error}</span>;
  return null;
}

export function AccountForm({ account }: { account: LinkedinAccount }) {
  const [state, action, pending] = useActionState(saveAccount.bind(null, account.id), undefined);
  const l = account.limits;
  const fields: [string, string, number][] = [
    ["invitesPerDay", "Einladungen pro Tag", l.invitesPerDay],
    ["visitsPerDay", "Profilbesuche pro Tag", l.visitsPerDay],
    ["messagesPerDay", "Nachrichten pro Tag", l.messagesPerDay],
    ["rampPerWeek", "Steigerung pro Woche (+)", l.rampPerWeek],
    ["delayMinSec", "Pause zwischen Aktionen von (Sek.)", l.delayMinSec ?? 45],
    ["delayMaxSec", "bis (Sek.)", l.delayMaxSec ?? 150],
  ];
  return (
    <form action={action} className="card space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="label" htmlFor="name">Kontoname (nur intern)</label>
          <input className="input" id="name" name="name" defaultValue={account.name} required />
        </div>
        <div>
          <label className="label" htmlFor="senderName">Absendername unter den Nachrichten ({"{{absender}}"})</label>
          <input className="input" id="senderName" name="senderName" defaultValue={account.senderName} placeholder="Vorname Nachname" />
        </div>
      </div>
      <div>
        <p className="label">Tageslimits für dieses Konto (gelten über alle Kampagnen)</p>
        <div className="grid gap-3 md:grid-cols-3">
          {fields.map(([k, label, v]) => (
            <div key={k}>
              <label className="label" htmlFor={k}>{label}</label>
              <input className="input" id={k} name={k} type="number" min={0} defaultValue={v} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Start bewusst niedrig. Die Limits steigen jede Woche automatisch um den Steigerungswert, höchstens bis zu den Werten der Kampagne.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>Speichern</button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function LiveForm({ account }: { account: LinkedinAccount }) {
  const [state, action, pending] = useActionState(setLive.bind(null, account.id), undefined);
  if (account.liveEnabled) {
    return (
      <form action={action} className="flex items-center gap-3">
        <input type="hidden" name="enable" value="0" />
        <button className="btn-danger" disabled={pending}>Echten Versand stoppen</button>
        <Status state={state} />
      </form>
    );
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="enable" value="1" />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="compleadlyOff" className="mt-1" />
        CompLeadly (oder ein anderes Tool) läuft für dieses LinkedIn-Konto nicht mehr.
      </label>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className="label" htmlFor="confirm">Zur Bestätigung FREIGEBEN eintippen</label>
          <input className="input" id="confirm" name="confirm" autoComplete="off" />
        </div>
        <button className="btn-danger" disabled={pending}>Echten Versand freigeben</button>
      </div>
      <Status state={state} />
    </form>
  );
}

export function ImportForm({ accountId, campaigns }: { accountId: number; campaigns: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState(importCompleadly.bind(null, accountId), undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="file" name="file" accept=".csv,.json,text/csv,application/json" className="text-sm" />
      <div>
        <label className="label" htmlFor="campaignId">Kampagne zuordnen</label>
        <select className="input" id="campaignId" name="campaignId" defaultValue="0">
          <option value="0">Automatisch nach Workflow-Name (sonst keine)</option>
          {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="continue" className="mt-1" />
        <span>
          Laufende Sequenzen fortsetzen: Frisch Vernetzte (höchstens 14 Tage) bekommen Nachricht 1, wer Nachricht 1 mit bekanntem Datum hat und nicht
          geantwortet hat, bekommt Nachricht 2. Alle anderen werden gesperrt. Nur nutzen, wenn CompLeadly für dieses Konto aus ist.
        </span>
      </label>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Importiere …" : "Importieren"}</button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action} className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
      <div>
        <label className="label" htmlFor="current">Aktuelles Passwort</label>
        <input className="input" id="current" name="current" type="password" autoComplete="current-password" required />
      </div>
      <div>
        <label className="label" htmlFor="next">Neues Passwort (mind. 10 Zeichen)</label>
        <input className="input" id="next" name="next" type="password" autoComplete="new-password" required />
      </div>
      <button className="btn-secondary" disabled={pending}>Ändern</button>
      <div className="md:col-span-3"><Status state={state} /></div>
    </form>
  );
}

export function ClaudeTokenForm({ mcpUrl }: { mcpUrl: string }) {
  const [state, action, pending] = useActionState(createClaudeToken, undefined);
  return (
    <div className="space-y-3">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <div>
          <label className="label" htmlFor="tokName">Name</label>
          <input className="input" id="tokName" name="name" defaultValue="Claude" required maxLength={60} />
        </div>
        <div>
          <label className="label" htmlFor="tokScope">Rechte</label>
          <select className="input" id="tokScope" name="scope" defaultValue="lesen">
            <option value="lesen">Nur lesen</option>
            <option value="bremsen">Lesen und bremsen (Pause, Stopp, Probelauf)</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="tokDays">Gültig</label>
          <select className="input" id="tokDays" name="days" defaultValue="90">
            <option value="30">30 Tage</option>
            <option value="90">90 Tage</option>
            <option value="365">1 Jahr</option>
          </select>
        </div>
        <button className="btn-primary" disabled={pending}>Schlüssel anlegen</button>
      </form>
      <Status state={state} />
      {state?.token && (
        <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-medium">Jetzt kopieren, er wird nicht noch einmal angezeigt:</p>
          <input className="input font-mono" readOnly value={state.token} onFocus={(e) => e.currentTarget.select()} />
          <p>In Claude: Einstellungen → Konnektoren → „Benutzerdefinierten Konnektor hinzufügen“, Adresse <code>{mcpUrl}</code>, dann den Schlüssel als Token eintragen.</p>
          <p>Claude Code: <code className="break-all">claude mcp add --transport http linkedin-tool {mcpUrl} --header &quot;Authorization: Bearer {state.token}&quot;</code></p>
        </div>
      )}
    </div>
  );
}
