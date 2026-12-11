"use client";

import { useActionState, useEffect, useState } from "react";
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

/** Eine Funktion (Schritt) der Kampagne mit ihren eigenen Einstellungen, wie in der Workflow-Ansicht */
function Step({ id, nr, title, summary, off, open, children }: {
  id: string; nr: string; title: string; summary: string; off?: boolean; open?: boolean; children: React.ReactNode;
}) {
  return (
    <details id={`schritt-${id}`} open={open} className="card group scroll-mt-20 p-0 [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4">
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg text-sm font-bold ${off ? "bg-slate-100 text-slate-400" : "bg-brand-soft text-brand"}`}>{nr}</span>
        <span className="min-w-0 flex-1">
          <span className={`block font-semibold ${off ? "text-slate-500" : ""}`}>{title}</span>
          <span className="block truncate text-xs text-slate-500">{summary}</span>
        </span>
        <span className="text-xs text-brand group-open:hidden">Einstellungen</span>
        <span className="hidden text-xs text-slate-500 group-open:inline">schließen</span>
      </summary>
      <div className="space-y-4 border-t border-slate-100 p-4">{children}</div>
    </details>
  );
}

const range = (min: number, max: number) => (max <= 0 ? "aus" : min === max ? `${max} je Lauf` : `${min} bis ${max} je Lauf`);
const upTo = (max: number) => (max <= 0 ? "aus" : `bis ${max} je Lauf`);

export function CampaignForm({ campaign, senderName }: { campaign: Campaign; senderName: string }) {
  const [state, action, pending] = useActionState(saveCampaign.bind(null, campaign.id), undefined);
  const [m1, setM1] = useState(campaign.message1);
  const [im, setIm] = useState(campaign.inmailText);
  const [m2, setM2] = useState(campaign.message2);
  const [sample, setSample] = useState(0);
  const s = campaign.settings;
  const lead = SAMPLES[sample];
  const sender = senderName || "(Absendername in den Einstellungen)";
  const unknown = [...unknownPlaceholders(m1), ...unknownPlaceholders(m2), ...unknownPlaceholders(im)];
  const hints = [
    ...textWarnings(m1).map((w) => `Nachricht 1: ${w}`),
    ...textWarnings(m2).map((w) => `Nachricht 2: ${w}`),
    ...textWarnings(im).map((w) => `InMail: ${w}`),
  ];
  const urls = campaign.searchUrls;

  // Link auf eine Funktion (z. B. #schritt-besuchen) klappt sie auf
  useEffect(() => {
    const openFromHash = () => {
      const el = window.location.hash ? document.getElementById(window.location.hash.slice(1)) : null;
      if (el instanceof HTMLDetailsElement) {
        el.open = true;
        el.scrollIntoView({ block: "start" });
      }
    };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);

  const sampleSelect = (
    <label className="text-sm">
      Vorschau für{" "}
      <select className="input inline w-auto" value={sample} onChange={(e) => setSample(Number(e.target.value))}>
        {SAMPLES.map((x, i) => <option key={x.label} value={i}>{x.label}</option>)}
      </select>
    </label>
  );
  const placeholders = (
    <p className="text-xs text-slate-500">
      Platzhalter: {Object.entries(PLACEHOLDERS).map(([k, v]) => <code key={k} className="mr-2" title={v}>{k}</code>)}
    </p>
  );
  const textWithPreview = (name: string, label: string, value: string, set: (v: string) => void) => (
    <div className="grid gap-4 md:grid-cols-2">
      <div>
        <label className="label" htmlFor={name}>{label}</label>
        <textarea
          className="input min-h-56 font-mono text-xs" id={name} name={name} value={value} onChange={(e) => set(e.target.value)}
          placeholder={"Eigener Text, z. B.\nHallo {{anrede}},\n\n…\n\nViele Grüße\n{{absender}}"}
        />
      </div>
      <div>
        <div className="flex items-center justify-between gap-2"><p className="label">Vorschau</p>{sampleSelect}</div>
        <div className="min-h-56 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{renderMessage(value, lead, sender)}</div>
      </div>
    </div>
  );

  return (
    <form action={action} className="space-y-3">
      <h2 className="pt-2 text-lg font-semibold">Funktionen und ihre Einstellungen</h2>
      <p className="text-xs text-slate-500">
        Tippe auf eine Funktion, um sie einzustellen. 0 schaltet sie aus. Die Tageslimits des Kontos (Einstellungen) gelten zusätzlich und haben Vorrang.
      </p>

      <Step id="allgemein" nr="⚙" title="Allgemein: Name, Tage, Zeitfenster"
        summary={`${ORDER.filter((d) => campaign.weekdays.includes(d)).map((d) => WEEKDAYS[d]).join(" ") || "keine Tage"} · ${s.window.start}–${s.window.end} Uhr`}>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="label" htmlFor="name">Name</label>
            <input className="input" id="name" name="name" defaultValue={campaign.name} required />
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
          <label className="flex items-center gap-2 self-end text-sm">
            <input type="checkbox" name="skipWithoutPhoto" defaultChecked={s.skipWithoutPhoto} />
            Profile ohne Foto überspringen (gilt für alle Funktionen)
          </label>
        </div>
      </Step>

      <Step id="profilbesucher" nr="1" title="Profilbesucher einladen" summary={upTo(s.visitorInvites.max)} off={s.visitorInvites.max <= 0}>
        <p className="text-xs text-slate-500">Personen, die dein Profil angesehen haben, bekommen eine Einladung ohne Notiz. Ohne LinkedIn Premium liefert LinkedIn nur wenige Besucher.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="visitorInvitesMax" label="Einladungen je Lauf, max." value={s.visitorInvites.max} />
        </div>
      </Step>

      <Step id="besuchen" nr="2" title="Zielgruppe: Profile besuchen und folgen"
        summary={`${urls.length ? `${urls.length} Suchlink${urls.length > 1 ? "s" : ""}` : "Kein Suchlink, bitte Zielgruppe eintragen"} · ${range(s.visitFollow.min, s.visitFollow.max)}`}
        off={s.visitFollow.max <= 0} open={urls.length === 0}>
        <div>
          <label className="label" htmlFor="searchUrls">Zielgruppe: LinkedIn-Suchlinks (einer pro Zeile, werden nacheinander abgearbeitet)</label>
          <textarea className="input min-h-24 font-mono text-xs" id="searchUrls" name="searchUrls" defaultValue={urls.join("\n")} placeholder="https://www.linkedin.com/search/results/people/?…" />
          <p className="mt-1 text-xs text-slate-500">
            So geht es: In LinkedIn die Personensuche mit Filtern einstellen, dann die Adresse aus der Browserzeile kopieren und hier einfügen.
            Sales-Navigator-Links gehen nur mit Sales-Navigator-Abo und werden derzeit nicht angenommen.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="visitFollowMin" label="Besuchen + folgen, von" value={s.visitFollow.min} />
          <Num name="visitFollowMax" label="bis" value={s.visitFollow.max} />
        </div>
        <p className="text-xs text-slate-500">Bereits Eingeladene, Vernetzte und Personen auf der Sperrliste werden übersprungen. Leads per CSV: unten „Leads importieren“.</p>
      </Step>

      <Step id="einladen" nr="3" title="Vernetzen: Einladung ohne Notiz" summary={`${range(s.invites.min, s.invites.max)} · an besuchte Personen der Zielgruppe`} off={s.invites.max <= 0}>
        <p className="text-xs text-slate-500">Geht an Personen aus Schritt 2, frühestens 2 Std. nach dem Besuch. Die Zielgruppe stellst du in Schritt 2 ein.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="invitesMin" label="Einladungen, von" value={s.invites.min} />
          <Num name="invitesMax" label="bis" value={s.invites.max} />
        </div>
      </Step>

      <Step id="inmail" nr="3b" title="InMail an offene Profile (statt Einladung)" summary={`${upTo(s.inmail?.max ?? 0)} · braucht LinkedIn Premium`} off={(s.inmail?.max ?? 0) <= 0}>
        <p className="text-xs text-slate-500">Besuchte Personen mit offenem Profil bekommen eine InMail statt einer Einladung (frühestens 2 Std. nach dem Besuch). Antwortet jemand, stoppt alles.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="inmailMax" label="InMails je Lauf, max." value={s.inmail?.max ?? 0} />
        </div>
        <div>
          <label className="label" htmlFor="inmailSubject">Betreff</label>
          <input className="input" id="inmailSubject" name="inmailSubject" defaultValue={campaign.inmailSubject} placeholder="Eigener Betreff" />
        </div>
        {placeholders}
        {textWithPreview("inmailText", "InMail-Text", im, setIm)}
      </Step>

      <Step id="zurueckziehen" nr="4" title="Alte Einladungen zurückziehen" summary={`${upTo(s.withdraw.max)} · älter als ${s.withdraw.olderThanDays} Tage`} off={s.withdraw.max <= 0}>
        <p className="text-xs text-slate-500">Achtung: Zieht alle alten offenen Einladungen des Kontos zurück, auch solche, die nicht über das Tool verschickt wurden.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="withdrawMax" label="Zurückziehen je Lauf, max." value={s.withdraw.max} />
          <Num name="withdrawOlderThanDays" label="älter als (Tage)" value={s.withdraw.olderThanDays} />
        </div>
      </Step>

      <Step id="nachricht1" nr="5" title="Nachricht 1 an neue Kontakte"
        summary={`${upTo(s.message1.max)} · Vernetzung max. ${s.message1.maxConnectionAgeDays} Tage alt${m1.trim() ? "" : " · Text fehlt"}`} off={s.message1.max <= 0}>
        <p className="text-xs text-slate-500">Nur an Personen ohne bisherigen Nachrichtenverlauf. Jede Nachricht je Person nur einmal.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="message1Max" label="Nachrichten je Lauf, max." value={s.message1.max} />
          <Num name="message1MaxAge" label="Vernetzung höchstens (Tage) alt" value={s.message1.maxConnectionAgeDays} />
        </div>
        {placeholders}
        {textWithPreview("message1", "Text Nachricht 1", m1, setM1)}
      </Step>

      <Step id="nachricht2" nr="6" title="Nachricht 2 (Nachfassen)"
        summary={`${upTo(s.message2.max)} · frühestens ${s.message2.minDaysAfterMessage1} Tage nach Nachricht 1${m2.trim() ? "" : " · Text fehlt"}`} off={s.message2.max <= 0}>
        <p className="text-xs text-slate-500">Nur wenn auf Nachricht 1 keine Antwort kam. Bei jeder Antwort stoppt alles für diese Person.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="message2Max" label="Nachrichten je Lauf, max." value={s.message2.max} />
          <Num name="message2MinDays" label="frühestens (Tage) nach Nachricht 1" value={s.message2.minDaysAfterMessage1} />
        </div>
        {placeholders}
        {textWithPreview("message2", "Text Nachricht 2", m2, setM2)}
      </Step>

      <Step id="liken" nr="7" title="Beiträge liken (Version 2)" summary={upTo(s.likePosts?.max ?? 0)} off={(s.likePosts?.max ?? 0) <= 0}>
        <p className="text-xs text-slate-500">Neuester eigener Beitrag vernetzter Kontakte (höchstens 60 Tage alt), je Person einmal.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="likePostsMax" label="Likes je Tag, max." value={s.likePosts?.max ?? 0} />
        </div>
      </Step>

      <Step id="firmen" nr="8" title="Unternehmensseiten folgen (Version 2)" summary={upTo(s.followCompany?.max ?? 0)} off={(s.followCompany?.max ?? 0) <= 0}>
        <p className="text-xs text-slate-500">Folgt der aktuellen Firma besuchter Kontakte, je Firma einmal.</p>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Num name="followCompanyMax" label="Firmen je Tag, max." value={s.followCompany?.max ?? 0} />
        </div>
      </Step>

      {unknown.length > 0 && <p className="text-sm text-red-600">Unbekannter Platzhalter: {unknown.join(", ")}</p>}
      {hints.length > 0 && (
        <ul className="list-disc pl-5 text-sm text-amber-700">
          {hints.map((h) => <li key={h}>{h}</li>)}
        </ul>
      )}

      <div className="sticky bottom-0 z-10 -mx-1 flex items-center gap-3 bg-white/90 px-1 py-3 backdrop-blur">
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : "Alle Einstellungen speichern"}</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
