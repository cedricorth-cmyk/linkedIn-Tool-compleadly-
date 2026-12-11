"use client";

import Link from "next/link";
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

/** Felder je Funktion: nur diese werden beim Speichern geschickt, der Rest bleibt unverändert */
const FIELDS: Record<string, string[]> = {
  allgemein: ["name", "weekdays", "windowStart", "windowEnd", "skipWithoutPhoto"],
  profilbesucher: ["visitorInvitesMax"],
  besuchen: ["audienceId", "visitFollowMin", "visitFollowMax"],
  inmail: ["inmailMax", "inmailSubject", "inmailText"],
  einladen: ["invitesMin", "invitesMax"],
  zurueckziehen: ["withdrawMax", "withdrawOlderThanDays"],
  nachricht1: ["message1Max", "message1MaxAge", "message1"],
  nachricht2: ["message2Max", "message2MinDays", "message2"],
  liken: ["likePostsMax"],
  firmen: ["followCompanyMax"],
};

const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-slate-500">{children}</p>;

/** Einstellungen einer einzelnen Funktion (eigene Seite je Funktion) */
export function FunctionForm({ campaign, senderName, fn, audiences = [] }: {
  campaign: Campaign; senderName: string; fn: string; audiences?: { id: number; name: string; links: number }[];
}) {
  const [state, action, pending] = useActionState(saveCampaign.bind(null, campaign.id), undefined);
  const [text, setText] = useState(fn === "nachricht1" ? campaign.message1 : fn === "nachricht2" ? campaign.message2 : campaign.inmailText);
  const [sample, setSample] = useState(0);
  const s = campaign.settings;
  const lead = SAMPLES[sample];
  const sender = senderName || "(Absendername in den Einstellungen)";
  const textName = fn === "nachricht1" ? "message1" : fn === "nachricht2" ? "message2" : "inmailText";
  const hasText = ["nachricht1", "nachricht2", "inmail"].includes(fn);
  const unknown = hasText ? unknownPlaceholders(text) : [];
  const warnings = hasText ? textWarnings(text) : [];

  const textEditor = (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        Platzhalter: {Object.entries(PLACEHOLDERS).map(([k, v]) => <code key={k} className="mr-2" title={v}>{k}</code>)}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label className="label" htmlFor={textName}>Text</label>
          <textarea
            className="input min-h-64 font-mono text-xs" id={textName} name={textName} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={"Eigener Text, z. B.\nHallo {{anrede}},\n\n…\n\nViele Grüße\n{{absender}}"}
          />
        </div>
        <div>
          <div className="flex items-center justify-between gap-2">
            <p className="label">Vorschau</p>
            <select className="input w-auto py-1 text-xs" value={sample} onChange={(e) => setSample(Number(e.target.value))} aria-label="Vorschau für">
              {SAMPLES.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}
            </select>
          </div>
          <div className="min-h-64 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{renderMessage(text, lead, sender)}</div>
        </div>
      </div>
      {unknown.length > 0 && <p className="text-sm text-red-600">Unbekannter Platzhalter: {unknown.join(", ")}</p>}
      {warnings.length > 0 && <ul className="list-disc pl-5 text-sm text-amber-700">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
    </div>
  );

  return (
    <form action={action} className="space-y-4">
      {(FIELDS[fn] ?? []).map((f) => <input key={f} type="hidden" name="_fields" value={f} />)}

      {fn === "allgemein" && (
        <section className="card grid gap-4 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="name">Name der Kampagne</label>
            <input className="input" id="name" name="name" defaultValue={campaign.name} required />
          </div>
          <fieldset>
            <legend className="label">Wochentage</legend>
            <div className="flex flex-wrap gap-3">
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
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" name="skipWithoutPhoto" defaultChecked={s.skipWithoutPhoto} />
            Profile ohne Foto überspringen (gilt für alle Funktionen)
          </label>
        </section>
      )}

      {fn === "profilbesucher" && (
        <section className="card space-y-4">
          <Hint>Personen, die dein Profil angesehen haben, bekommen eine Einladung ohne Notiz. Ohne LinkedIn Premium liefert LinkedIn nur wenige Besucher.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="visitorInvitesMax" label="Einladungen je Lauf, max." value={s.visitorInvites.max} />
          </div>
        </section>
      )}

      {fn === "besuchen" && (
        <>
          <section className="card space-y-2">
            <h2 className="font-semibold">Zielgruppe</h2>
            <label className="label" htmlFor="audienceId">Welche Zielgruppe soll besucht werden?</label>
            <select className="input" id="audienceId" name="audienceId" defaultValue={campaign.audienceId ?? ""}>
              <option value="">Keine Zielgruppe gewählt</option>
              {audiences.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.links} Suchlink{a.links === 1 ? "" : "s"})</option>)}
            </select>
            <Hint>
              Zielgruppen legst du unter <Link href="/zielgruppen">Zielgruppen</Link> an (Menü unter deinem Kürzel bzw. links).
              Änderungen dort gelten sofort für alle Kampagnen, die sie nutzen.
            </Hint>
          </section>
          <section className="card space-y-4">
            <h2 className="font-semibold">Menge</h2>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Num name="visitFollowMin" label="Profile je Lauf, von" value={s.visitFollow.min} />
              <Num name="visitFollowMax" label="bis" value={s.visitFollow.max} />
            </div>
            <Hint>Jedes besuchte Profil wird auch gefolgt. Bereits Eingeladene, Vernetzte und Personen auf der Sperrliste werden übersprungen.</Hint>
          </section>
        </>
      )}

      {fn === "inmail" && (
        <section className="card space-y-4">
          <Hint>Besuchte Personen mit offenem Profil bekommen eine InMail statt einer Einladung (frühestens 2 Std. nach dem Besuch). Braucht LinkedIn Premium. Antwortet jemand, stoppt alles.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="inmailMax" label="InMails je Lauf, max." value={s.inmail?.max ?? 0} />
          </div>
          <div>
            <label className="label" htmlFor="inmailSubject">Betreff</label>
            <input className="input" id="inmailSubject" name="inmailSubject" defaultValue={campaign.inmailSubject} placeholder="Eigener Betreff" />
          </div>
          {textEditor}
        </section>
      )}

      {fn === "einladen" && (
        <section className="card space-y-4">
          <Hint>Einladung ohne Notiz an Personen, die „Besuchen und Folgen“ besucht hat, frühestens 2 Std. nach dem Besuch. Die Zielgruppe stellst du dort ein.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="invitesMin" label="Einladungen je Lauf, von" value={s.invites.min} />
            <Num name="invitesMax" label="bis" value={s.invites.max} />
          </div>
        </section>
      )}

      {fn === "zurueckziehen" && (
        <section className="card space-y-4">
          <Hint>Achtung: Zieht alle alten offenen Einladungen des Kontos zurück, auch solche, die nicht über das Tool verschickt wurden.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="withdrawMax" label="Je Lauf, max." value={s.withdraw.max} />
            <Num name="withdrawOlderThanDays" label="Einladung älter als (Tage)" value={s.withdraw.olderThanDays} />
          </div>
        </section>
      )}

      {fn === "nachricht1" && (
        <section className="card space-y-4">
          <Hint>Geht an neue Kontakte ohne bisherigen Nachrichtenverlauf. Jede Nachricht je Person nur einmal.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="message1Max" label="Nachrichten je Lauf, max." value={s.message1.max} />
            <Num name="message1MaxAge" label="Vernetzung höchstens (Tage) alt" value={s.message1.maxConnectionAgeDays} />
          </div>
          {textEditor}
        </section>
      )}

      {fn === "nachricht2" && (
        <section className="card space-y-4">
          <Hint>Nur wenn auf Nachricht 1 keine Antwort kam. Bei jeder Antwort stoppt alles für diese Person.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="message2Max" label="Nachrichten je Lauf, max." value={s.message2.max} />
            <Num name="message2MinDays" label="Frühestens (Tage) nach Nachricht 1" value={s.message2.minDaysAfterMessage1} />
          </div>
          {textEditor}
        </section>
      )}

      {fn === "liken" && (
        <section className="card space-y-4">
          <Hint>Liked den neuesten eigenen Beitrag vernetzter Kontakte (höchstens 60 Tage alt), je Person einmal.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="likePostsMax" label="Likes je Tag, max." value={s.likePosts?.max ?? 0} />
          </div>
        </section>
      )}

      {fn === "firmen" && (
        <section className="card space-y-4">
          <Hint>Folgt der aktuellen Firma besuchter Kontakte, je Firma einmal.</Hint>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="followCompanyMax" label="Firmen je Tag, max." value={s.followCompany?.max ?? 0} />
          </div>
        </section>
      )}

      {fn !== "allgemein" && <p className="text-xs text-slate-500">0 schaltet die Funktion aus. Die Tageslimits des Kontos gelten zusätzlich und haben Vorrang.</p>}
      <div className="sticky bottom-0 z-10 flex items-center gap-3 bg-white/90 py-3 backdrop-blur">
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : "Speichern"}</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
