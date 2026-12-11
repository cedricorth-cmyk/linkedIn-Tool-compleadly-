"use client";

import { useActionState, useState } from "react";
import type { AccountLimits, LimitProfile, LinkedinAccount, LinkedinPlan } from "@/db/schema";
import { LIMIT_PRESETS, PLAN_LABEL, presetFor } from "@/lib/defaults";
import { changePassword, createClaudeToken, importCompleadly, saveAccount, saveWeeklySettings, sendTestMail, setLinkedinPlan, setLive, type FormState } from "../actions";

function Status({ state }: { state: FormState }) {
  if (state?.ok) return <span className="text-sm text-emerald-700">{state.ok}</span>;
  if (state?.error) return <span className="text-sm text-red-600">{state.error}</span>;
  return null;
}

type LimitKey = "invitesPerDay" | "invitesMax" | "invitesPerWeek" | "visitsPerDay" | "visitsMax" | "messagesPerDay" | "messagesMax"
  | "rampPerWeek" | "withdrawPerDay" | "delayMinSec" | "delayMaxSec";

const LIMIT_FIELDS: { key: LimitKey; label: string }[] = [
  { key: "invitesPerDay", label: "Einladungen am Tag (Start)" },
  { key: "invitesMax", label: "Einladungen am Tag (höchstens)" },
  { key: "invitesPerWeek", label: "Einladungen je 7 Tage (höchstens)" },
  { key: "visitsPerDay", label: "Profilbesuche am Tag (Start)" },
  { key: "visitsMax", label: "Profilbesuche am Tag (höchstens)" },
  { key: "messagesPerDay", label: "Nachrichten am Tag (Start)" },
  { key: "messagesMax", label: "Nachrichten am Tag (höchstens)" },
  { key: "rampPerWeek", label: "Steigerung je Woche (+)" },
  { key: "withdrawPerDay", label: "Zurückziehen am Tag (höchstens)" },
  { key: "delayMinSec", label: "Pause zwischen Aktionen von (Sek.)" },
  { key: "delayMaxSec", label: "bis (Sek.)" },
];

function valuesOf(l: AccountLimits): Record<LimitKey, number> {
  return {
    invitesPerDay: l.invitesPerDay, invitesMax: l.invitesMax ?? l.invitesPerDay, invitesPerWeek: l.invitesPerWeek ?? 100,
    visitsPerDay: l.visitsPerDay, visitsMax: l.visitsMax ?? l.visitsPerDay,
    messagesPerDay: l.messagesPerDay, messagesMax: l.messagesMax ?? l.messagesPerDay,
    rampPerWeek: l.rampPerWeek, withdrawPerDay: l.withdrawPerDay ?? 25,
    delayMinSec: l.delayMinSec ?? 45, delayMaxSec: l.delayMaxSec ?? 150,
  };
}

const n = (v: number, one: string, many: string) => `${v} ${v === 1 ? one : many}`;

export type TodayInfo = { week: number; invites: number; visits: number; messages: number; invitesLast7Days: number };

export function AccountForm({ account, today }: { account: LinkedinAccount; today: TodayInfo }) {
  const [state, action, pending] = useActionState(saveAccount.bind(null, account.id), undefined);
  const [profile, setProfile] = useState<LimitProfile>(account.limits.profile ?? "eigen");
  const [vals, setVals] = useState(valuesOf(account.limits));
  const choose = (key: Exclude<LimitProfile, "eigen">) => {
    setProfile(key);
    setVals(valuesOf(presetFor(key, account.linkedinPlan).limits));
  };
  const hint = profile === "eigen" ? "Eigene Werte. Eine Voreinstellung lädt empfohlene Werte, danach ist alles änderbar." : presetFor(profile, account.linkedinPlan).hint;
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
      <div className="space-y-2">
        <p className="label">LinkedIn-Limits für dieses Konto (gelten über alle Kampagnen)</p>
        <p className="text-sm text-slate-600">
          Heute gilt (Woche {today.week} der Steigerung): <strong>{n(today.invites, "Einladung", "Einladungen")}, {n(today.visits, "Besuch", "Besuche")}, {n(today.messages, "Nachricht", "Nachrichten")}</strong>.
          {" "}Einladungen in den letzten 7 Tagen: <strong>{today.invitesLast7Days} von {account.limits.invitesPerWeek ?? 100}</strong>.
        </p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Voreinstellung">
          {(Object.keys(LIMIT_PRESETS) as Exclude<LimitProfile, "eigen">[]).map((k) => (
            <button key={k} type="button" onClick={() => choose(k)} aria-pressed={profile === k}
              className={profile === k ? "btn-primary" : "btn-secondary"}>
              {LIMIT_PRESETS[k].label}
            </button>
          ))}
          <button type="button" onClick={() => setProfile("eigen")} aria-pressed={profile === "eigen"} className={profile === "eigen" ? "btn-primary" : "btn-secondary"}>Eigene Werte</button>
        </div>
        <p className="text-xs text-slate-500">{hint}</p>
        <input type="hidden" name="profile" value={profile} />
        <div className="grid gap-3 md:grid-cols-3">
          {LIMIT_FIELDS.map(({ key, label }) => (
            <div key={key}>
              <label className="label" htmlFor={key}>{label}</label>
              <input className="input" id={key} name={key} type="number" min={0} value={vals[key]}
                onChange={(e) => { setVals({ ...vals, [key]: Number(e.target.value) }); setProfile("eigen"); }} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Die Tageslimits steigen jede Woche um den Steigerungswert, bis zum Höchstwert. Zusätzlich gelten die Werte jeder Kampagne.
          Ein Wechsel der Voreinstellung startet die Steigerung neu bei Woche 1, ebenso jede automatische Pause nach einer Warnung von LinkedIn.
        </p>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>Speichern</button>
        <Status state={state} />
      </div>
    </form>
  );
}

/** LinkedIn-Abo: wird beim Verbinden erkannt; sonst (oder zur Korrektur) hier angeben */
export function PlanForm({ account }: { account: LinkedinAccount }) {
  const [state, action, pending] = useActionState(setLinkedinPlan.bind(null, account.id), undefined);
  const plan = account.linkedinPlan;
  const known = !!plan;
  return (
    <form action={action} className={`card space-y-3 ${known ? "" : "border-amber-300 bg-amber-50"}`}>
      <h2 className="font-semibold">LinkedIn-Abo</h2>
      {known ? (
        <p className="text-sm text-slate-600">
          <strong>{PLAN_LABEL[plan!]}</strong>{" "}
          {account.linkedinPlanSource === "erkannt" ? "(beim Verbinden automatisch erkannt)" : "(von dir angegeben)"}. Stimmt das nicht, hier ändern.
        </p>
      ) : (
        <p className="text-sm text-slate-700">
          {account.unipileAccountId
            ? "Das Abo ließ sich nicht automatisch erkennen. Welches LinkedIn-Abo hat dieses Konto?"
            : "Wird beim Verbinden mit LinkedIn automatisch erkannt. Du kannst es schon vorher angeben."}
          {" "}Davon hängen das empfohlene Wochenlimit (100 ohne, 150 mit Abo) und InMails ab. Bis dahin rechnet das Tool vorsichtig mit 100.
        </p>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="LinkedIn-Abo">
        {(Object.keys(PLAN_LABEL) as LinkedinPlan[]).map((k) => (
          <button key={k} name="plan" value={k} disabled={pending} aria-pressed={plan === k}
            className={plan === k ? "btn-primary" : "btn-secondary"}>
            {PLAN_LABEL[k]}
          </button>
        ))}
      </div>
      <Status state={state} />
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

const DAYS = [[1, "Montag"], [2, "Dienstag"], [3, "Mittwoch"], [4, "Donnerstag"], [5, "Freitag"], [6, "Samstag"], [0, "Sonntag"]] as const;

/** Wochenbericht: an/aus, Wochentag, Uhrzeit */
export function WeeklyForm({ prefs }: { prefs: { on: boolean; weekday: number; time: string } }) {
  const [state, action, pending] = useActionState(saveWeeklySettings, undefined);
  return (
    <form action={action} className="space-y-3">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="on" defaultChecked={prefs.on} /> Wochenbericht schicken
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="weekday">Tag</label>
          <select className="input w-40" id="weekday" name="weekday" defaultValue={prefs.weekday}>
            {DAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="time">Uhrzeit</label>
          <input className="input w-32" id="time" name="time" type="time" defaultValue={prefs.time} />
        </div>
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : "Speichern"}</button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function TestMailForm() {
  const [state, action, pending] = useActionState(sendTestMail, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <button className="btn-secondary" disabled={pending}>{pending ? "Senden …" : "Testmail an mich senden"}</button>
      <Status state={state} />
    </form>
  );
}
