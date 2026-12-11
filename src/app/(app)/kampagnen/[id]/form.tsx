"use client";

import { useActionState, useState } from "react";
import type { Campaign } from "@/db/schema";
import { WEEKDAYS } from "@/lib/defaults";
import { PLACEHOLDERS, renderMessage, textWarnings, unknownPlaceholders } from "@/lib/salutation";
import { importLeads, saveCampaign } from "../../actions";

export function LeadImportForm({ campaignId }: { campaignId: number }) {
  const [state, action, pending] = useActionState(importLeads.bind(null, campaignId), undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="file" name="file" accept=".csv,text/csv" className="text-sm" />
      <button className="btn-primary" disabled={pending}>{pending ? "Importiere …" : "Importieren"}</button>
      {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
      {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
    </form>
  );
}

const ORDER = [1, 2, 3, 4, 5, 6, 0];

const SAMPLES = [
  { label: "Herr Müller", firstName: "Jens", lastName: "Müller", gender: "m" as const, company: "Müller Maschinenbau GmbH" },
  { label: "Frau Schulz", firstName: "Anna", lastName: "Schulz", gender: "w" as const, company: "Schulz Handel KG" },
  { label: "Nachname abgekürzt", firstName: "Thomas", lastName: "K.", gender: "m" as const, company: "" },
  { label: "Geschlecht unsicher", firstName: "Kim", lastName: "Berger", gender: null, company: "" },
];

function Num({ name, label, value }: { name: string; label: string; value: number }) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} type="number" min={0} defaultValue={value} />
    </div>
  );
}

export function CampaignForm({ campaign, senderName }: { campaign: Campaign; senderName: string }) {
  const [state, action, pending] = useActionState(saveCampaign.bind(null, campaign.id), undefined);
  const [m1, setM1] = useState(campaign.message1);
  const [im, setIm] = useState(campaign.inmailText);
  const [m2, setM2] = useState(campaign.message2);
  const [sample, setSample] = useState(0);
  const s = campaign.settings;
  const lead = SAMPLES[sample];
  const unknown = [...unknownPlaceholders(m1), ...unknownPlaceholders(m2), ...unknownPlaceholders(im)];
  const hints = [
    ...textWarnings(m1).map((w) => `Nachricht 1: ${w}`),
    ...textWarnings(m2).map((w) => `Nachricht 2: ${w}`),
    ...textWarnings(im).map((w) => `InMail: ${w}`),
  ];

  return (
    <form action={action} className="space-y-6">
      <section className="card grid gap-4 md:grid-cols-2">
        <div>
          <label className="label" htmlFor="name">Name</label>
          <input className="input" id="name" name="name" defaultValue={campaign.name} required />
        </div>
        <div>
          <label className="label" htmlFor="searchUrls">LinkedIn-Suchlinks der Zielgruppe (einer pro Zeile, werden nacheinander abgearbeitet)</label>
          <textarea className="input min-h-20 font-mono text-xs" id="searchUrls" name="searchUrls" defaultValue={campaign.searchUrls.join("\n")} placeholder="https://www.linkedin.com/search/results/people/?…" />
        </div>
        <fieldset>
          <legend className="label">Wochentage</legend>
          <div className="flex flex-wrap gap-2">
            {ORDER.map((d) => (
              <label key={d} className="flex items-center gap-1 text-sm">
                <input type="checkbox" name="weekdays" value={d} defaultChecked={campaign.weekdays.includes(d)} />
                {WEEKDAYS[d]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="windowStart">Zeitfenster von</label>
            <input className="input" id="windowStart" name="windowStart" type="time" defaultValue={s.window.start} />
          </div>
          <div>
            <label className="label" htmlFor="windowEnd">bis</label>
            <input className="input" id="windowEnd" name="windowEnd" type="time" defaultValue={s.window.end} />
          </div>
        </div>
      </section>

      <section className="card space-y-4">
        <h2 className="font-semibold">Ablauf je Lauf</h2>
        <p className="text-xs text-slate-500">Die Tageslimits des Kontos (Einstellungen) gelten zusätzlich und haben Vorrang.</p>
        <div className="grid gap-4 md:grid-cols-4">
          <Num name="visitorInvitesMax" label="1. Profilbesucher einladen, max." value={s.visitorInvites.max} />
          <Num name="visitFollowMin" label="2. Besuchen + folgen, von" value={s.visitFollow.min} />
          <Num name="visitFollowMax" label="bis" value={s.visitFollow.max} />
          <div />
          <Num name="invitesMin" label="3. Einladungen ohne Notiz, von" value={s.invites.min} />
          <Num name="invitesMax" label="bis" value={s.invites.max} />
          <Num name="withdrawMax" label="4. Zurückziehen, max." value={s.withdraw.max} />
          <Num name="withdrawOlderThanDays" label="älter als (Tage)" value={s.withdraw.olderThanDays} />
          <Num name="message1Max" label="5. Nachricht 1, max." value={s.message1.max} />
          <Num name="message1MaxAge" label="Vernetzung höchstens (Tage) alt" value={s.message1.maxConnectionAgeDays} />
          <Num name="message2Max" label="6. Nachricht 2, max." value={s.message2.max} />
          <Num name="message2MinDays" label="frühestens (Tage) nach Nachricht 1" value={s.message2.minDaysAfterMessage1} />
        </div>
        <h3 className="pt-2 text-sm font-semibold">Version 2 (0 = aus)</h3>
        <div className="grid gap-4 md:grid-cols-4">
          <Num name="likePostsMax" label="Beiträge vernetzter Kontakte liken, max." value={s.likePosts?.max ?? 0} />
          <Num name="followCompanyMax" label="Unternehmensseiten folgen, max." value={s.followCompany?.max ?? 0} />
        </div>
        <h3 className="pt-2 text-sm font-semibold">InMails (0 = aus, braucht LinkedIn Premium)</h3>
        <div className="grid gap-4 md:grid-cols-4">
          <Num name="inmailMax" label="InMails an offene Profile, max." value={s.inmail?.max ?? 0} />
        </div>
        <p className="text-xs text-slate-500">
          Besuchte Personen mit offenem Profil bekommen eine InMail statt einer Einladung (frühestens 2 Std. nach dem Besuch). Antwortet jemand, stoppt alles wie bei Nachrichten. Text unten bei „Nachrichten“.
        </p>
        <p className="text-xs text-slate-500">
          Liken: neuester eigener Beitrag (höchstens 60 Tage alt), je Person einmal. Unternehmensseiten folgen bietet Unipile derzeit nicht an; im echten Betrieb wird der Schritt übersprungen und im Protokoll vermerkt.
        </p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="skipWithoutPhoto" defaultChecked={s.skipWithoutPhoto} />
          Profile ohne Foto überspringen
        </label>
      </section>

      <section className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Nachrichten</h2>
          <label className="text-sm">
            Vorschau für{" "}
            <select className="input inline w-auto" value={sample} onChange={(e) => setSample(Number(e.target.value))}>
              {SAMPLES.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-slate-500">
          Platzhalter: {Object.entries(PLACEHOLDERS).map(([k, v]) => <code key={k} className="mr-2" title={v}>{k}</code>)}
        </p>
        {[["message1", "Nachricht 1", m1, setM1], ["message2", "Nachricht 2", m2, setM2]].map(([name, label, value, set]) => (
          <div key={name as string} className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label" htmlFor={name as string}>{label as string}</label>
              <textarea
                className="input min-h-56 font-mono text-xs" id={name as string} name={name as string}
                value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)}
                placeholder={"Eigener Text, z. B.\nHallo {{anrede}},\n\n…\n\nViele Grüße\n{{absender}}"}
              />
            </div>
            <div>
              <p className="label">Vorschau</p>
              <div className="min-h-56 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{renderMessage(value as string, lead, senderName || "(Absendername in den Einstellungen)")}</div>
            </div>
          </div>
        ))}
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <label className="label" htmlFor="inmailSubject">InMail-Betreff</label>
            <input className="input" id="inmailSubject" name="inmailSubject" defaultValue={campaign.inmailSubject} placeholder="Eigener Betreff" />
            <label className="label" htmlFor="inmailText">InMail-Text</label>
            <textarea
              className="input min-h-44 font-mono text-xs" id="inmailText" name="inmailText" value={im} onChange={(e) => setIm(e.target.value)}
              placeholder="Eigener Text (nur nötig, wenn InMails eingeschaltet sind)"
            />
          </div>
          <div>
            <p className="label">Vorschau InMail</p>
            <div className="min-h-44 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{renderMessage(im, lead, senderName || "(Absendername in den Einstellungen)")}</div>
          </div>
        </div>
        {unknown.length > 0 && <p className="text-sm text-red-600">Unbekannter Platzhalter: {unknown.join(", ")}</p>}
        {hints.length > 0 && (
          <ul className="list-disc pl-5 text-sm text-amber-700">
            {hints.map((h) => <li key={h}>{h}</li>)}
          </ul>
        )}
      </section>

      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : "Speichern"}</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
