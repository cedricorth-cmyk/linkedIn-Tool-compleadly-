"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { Campaign } from "@/db/schema";
import { WEEKDAYS } from "@/lib/defaults";
import { PLACEHOLDERS, renderMessage, textWarnings, unknownPlaceholders } from "@/lib/salutation";
import { importLeads, saveCampaign } from "../../actions";
import { isSourceFn, needsConnected, parseSource } from "@/lib/lead-source";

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

function Check({ name, label, checked, hint }: { name: string; label: string; checked: boolean; hint?: string }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={checked} className="mt-0.5" />
      <span>{label}{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
    </label>
  );
}

function Words({ name, label, value, hint }: { name: string; label: string; value?: string[]; hint?: string }) {
  return (
    <div>
      <label className="label" htmlFor={name}>{label}</label>
      <input className="input" id={name} name={name} defaultValue={(value ?? []).join(", ")} placeholder="Wörter mit Komma trennen" />
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

/** Reiter „Erweitert“ wie in CompLeadly (sichtbar nur, wenn der Reiter gewählt ist; Felder werden trotzdem mitgeschickt) */
function Advanced({ children }: { children: React.ReactNode }) {
  return <section className="adv card space-y-4">{children}</section>;
}

/** Wie viele erweiterte Einstellungen je Funktion eingeschaltet sind (für die Zahl am Reiter) */
function activeAdvanced(fn: string, a: NonNullable<Campaign["settings"]["advanced"]>): number {
  const on = (x: unknown) => (Array.isArray(x) ? x.length > 0 : !!x);
  const list: Record<string, unknown[]> = {
    besuchen: [a.skipNonPremium, a.minConnections, a.minFollowers, a.requireWords, a.excludeWords, a.onExhausted === "abschalten", a.gender && a.gender !== "alle"],
    einladen: [a.inviteSkipOpenProfiles, a.inviteNote],
    zurueckziehen: [a.withdrawOnlyOwn],
    nachricht1: [a.messageExcludeWords],
    nachricht2: [a.messageExcludeWords],
  };
  return (list[fn] ?? []).filter(on).length;
}

const ADV_FNS = ["besuchen", "einladen", "zurueckziehen", "nachricht1", "nachricht2"];

/** „Einladungen vor dem 06.12. werden zurückgezogen“ */
function WithdrawHint({ days, now }: { days: number; now: number }) {
  const d = new Date(now - days * 86400_000);
  return <Hint>Einladungen, die vor dem <b>{d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" })}</b> verschickt wurden und noch offen sind, werden zurückgezogen.</Hint>;
}

/** Felder je Funktion: nur diese werden beim Speichern geschickt, der Rest bleibt unverändert */
const FIELDS: Record<string, string[]> = {
  allgemein: ["name", "weekdays", "windowStart", "windowEnd", "skipWithoutPhoto"],
  profilbesucher: ["visitorInvitesMax"],
  besuchen: ["audienceId", "visitFollowMin", "visitFollowMax", "advFollow", "advSkipNonPremium", "advMinConnections", "advMinFollowers", "advRequireWords", "advExcludeWords", "advOnExhausted", "advGender", "autoMode"],
  inmail: ["source", "inmailMax", "inmailSubject", "inmailText"],
  einladen: ["source", "invitesMin", "invitesMax", "advInviteSkipOpen", "advInviteNote", "autoMode"],
  zurueckziehen: ["withdrawMax", "withdrawOlderThanDays", "advWithdrawOnlyOwn", "autoMode"],
  nachricht1: ["source", "message1Max", "message1MaxAge", "message1", "advMessageExcludeWords", "autoMode"],
  nachricht2: ["source", "message2Max", "message2MinDays", "message2", "advMessageExcludeWords", "autoMode"],
  liken: ["source", "likePostsMax", "autoMode"],
  firmen: ["source", "followCompanyMax", "autoMode"],
};

const Hint = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-slate-500">{children}</p>;

/** Einstellungen einer einzelnen Funktion (eigene Seite je Funktion) */
export function FunctionForm({ campaign, senderName, fn, audiences = [], autoToday = null }: {
  campaign: Campaign; senderName: string; fn: string; audiences?: { id: number; name: string; links: number }[]; autoToday?: number | null;
}) {
  const [state, action, pending] = useActionState(saveCampaign.bind(null, campaign.id), undefined);
  const [text, setText] = useState(fn === "nachricht1" ? campaign.message1 : fn === "nachricht2" ? campaign.message2 : campaign.inmailText);
  const [sample, setSample] = useState(0);
  const s = campaign.settings;
  const a = s.advanced ?? {};
  const lead = SAMPLES[sample];
  const sender = senderName || "(Absendername in den Einstellungen)";
  const textName = fn === "nachricht1" ? "message1" : fn === "nachricht2" ? "message2" : "inmailText";
  const hasText = ["nachricht1", "nachricht2", "inmail"].includes(fn);
  const unknown = hasText ? unknownPlaceholders(text) : [];
  const warnings = hasText ? textWarnings(text) : [];
  const [tab, setTab] = useState<"funktion" | "erweitert">("funktion");
  const [srcSel, setSrcSel] = useState(s.sources?.[fn] ?? "kampagne");
  const [withdrawDays, setWithdrawDays] = useState(s.withdraw.olderThanDays);
  const [now] = useState(() => Date.now());
  const hasAdv = ADV_FNS.includes(fn);
  const advCount = activeAdvanced(fn, a);
  const [auto, setAuto] = useState(!!s.auto?.[fn as keyof NonNullable<typeof s.auto>]);
  /** Tageslimit wie in CompLeadly: „Automatisch“ (aus den Konto-Limits) oder „Von Hand“ */
  const limitMode = (manual: React.ReactNode, explain: string) => (
    <div className="space-y-3">
      <input type="hidden" name="_fn" value={fn} />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tageslimit">
        {([[true, "Automatisch"], [false, "Von Hand"]] as const).map(([v, l]) => (
          <label key={l} className={`cursor-pointer rounded-lg border px-3 py-1.5 text-sm ${auto === v ? "border-brand bg-brand-soft font-medium text-brand" : "border-slate-200 text-slate-600"}`}>
            <input type="radio" name="autoMode" value={v ? "auto" : "manuell"} checked={auto === v} onChange={() => setAuto(v)} className="sr-only" />{l}
          </label>
        ))}
      </div>
      {auto
        ? <Hint>{explain}{autoToday != null && <> Heute: <b>{autoToday}</b>.</>} Steigt mit den Konto-Limits (Einstellungen › Limits) und hält immer deren Sicherheitsgrenzen ein.</Hint>
        : null}
      <div className={auto ? "hidden" : ""}>{manual}</div>
    </div>
  );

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
          <p className="mt-1 text-right text-xs text-slate-500">{text.length} Zeichen (Text mit Platzhaltern)</p>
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
    <form action={action} data-tab={hasAdv ? tab : "funktion"} className="fn-form space-y-4">
      {(FIELDS[fn] ?? []).map((f) => <input key={f} type="hidden" name="_fields" value={f} />)}

      {hasAdv && (
        <div role="tablist" className="flex gap-1 border-b border-slate-200">
          {(["funktion", "erweitert"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === t ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
              {t === "funktion" ? "Funktion" : "Erweitert"}
              {t === "erweitert" && advCount > 0 && <span className="ml-1.5 rounded-full bg-brand-soft px-1.5 text-xs text-brand">{advCount} an</span>}
            </button>
          ))}
        </div>
      )}

      {isSourceFn(fn) && (() => {
        const cur = srcSel;
        const hints: Record<string, string> = {
          kampagne: "Nur Personen, die diese Kampagne selbst gefunden oder importiert hat.",
          profilbesucher: "Nur Personen, die dein Profil angesehen haben (über alle Kampagnen).",
          vernetzte: "Alle Personen, mit denen du vernetzt bist und die das Tool kennt (über alle Kampagnen).",
          alle: "Alle Personen, die das Tool kennt (über alle Kampagnen). Gesperrte, schon Angeschriebene und Antwortende werden trotzdem übersprungen.",
        };
        const kind = parseSource(cur).kind;
        return (
          <section className="basis card space-y-2">
            <h2 className="font-semibold">Quelle: an wen richtet sich diese Funktion?</h2>
            <input type="hidden" name="_srcFn" value={fn} />
            <select className="input" name="source" value={cur} onChange={(e) => setSrcSel(e.target.value)} aria-label="Quelle">
              <option value="kampagne">Personen dieser Kampagne (Standard)</option>
              {audiences.map((a) => <option key={a.id} value={`zielgruppe:${a.id}`}>Zielgruppe: {a.name}</option>)}
              <option value="profilbesucher">Profilbesucher</option>
              {(needsConnected(fn) || fn === "firmen") && <option value="vernetzte">Nur Vernetzte</option>}
              <option value="alle">Alle Kontakte</option>
            </select>
            <Hint>{kind === "zielgruppe" ? "Nur Personen, die aus den Suchlinks dieser Zielgruppe stammen (über alle Kampagnen)." : hints[kind]}</Hint>
          </section>
        );
      })()}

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
          <section className="basis card space-y-2">
            <h2 className="font-semibold">Quelle: Zielgruppe</h2>
            <label className="label" htmlFor="audienceId">Welche Zielgruppe soll besucht werden?</label>
            <select className="input" id="audienceId" name="audienceId" defaultValue={campaign.audienceId ?? ""}>
              <option value="">Keine Suche (nur importierte Leads)</option>
              {audiences.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.links} Suchlink{a.links === 1 ? "" : "s"})</option>)}
            </select>
            <Hint>
              Zielgruppen legst du unter <Link href="/zielgruppen">Zielgruppen</Link> an (Menü unter deinem Kürzel bzw. links).
              Änderungen dort gelten sofort für alle Kampagnen, die sie nutzen.
            </Hint>
          </section>
          <section className="basis card space-y-4">
            <h2 className="font-semibold">Tageslimit</h2>
            {limitMode(
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <Num name="visitFollowMin" label="Profile je Lauf, von" value={s.visitFollow.min} />
                <Num name="visitFollowMax" label="bis" value={s.visitFollow.max} />
              </div>,
              "So viele Besuche, wie „Vernetzen“ heute einladen kann, plus 5 Puffer für übersprungene Profile.",
            )}
            <Hint>Bereits Eingeladene, Vernetzte und Personen auf der Sperrliste werden übersprungen.</Hint>
            <Check name="advFollow" label="Besuchten Profilen auch folgen" checked={a.follow !== false} />
          </section>
          <Advanced>
            <h3 className="text-sm font-semibold">Überspringen</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <Check name="advSkipNonPremium" label="Profile ohne LinkedIn Premium" checked={!!a.skipNonPremium} />
              <p className="text-sm text-slate-500">Ohne Foto: unter <Link href={`/kampagnen/${campaign.id}/allgemein`}>Allgemeine Einstellungen</Link> (gilt für alle Funktionen).</p>
            </div>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Num name="advMinConnections" label="Mindestens Kontakte" value={a.minConnections ?? 0} />
              <Num name="advMinFollowers" label="Mindestens Follower" value={a.minFollowers ?? 0} />
            </div>
            <Hint>0 = egal. Profile darunter werden nach dem Besuch nicht weiter angesprochen. Liefert LinkedIn keine Zahl, wird nicht aussortiert.</Hint>
            <h3 className="text-sm font-semibold">Geschlecht</h3>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {([["alle", "Alle"], ["m", "Nur Männer"], ["w", "Nur Frauen"], ["bekannt", "Nur wenn erkennbar"]] as const).map(([v, l]) => (
                <label key={v} className="flex items-center gap-2"><input type="radio" name="advGender" value={v} defaultChecked={(a.gender ?? "alle") === v} /> {l}</label>
              ))}
            </div>
            <Hint>Das Geschlecht wird aus dem Vornamen geschätzt. „Nur wenn erkennbar“ besucht nur Personen, die du mit „Herr“ oder „Frau“ ansprechen kannst. Unsichere Namen werden bei jedem Filter übersprungen.</Hint>
            <h3 className="text-sm font-semibold">Profil-Überschrift</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <Words name="advRequireWords" label="Muss eines dieser Wörter enthalten" value={a.requireWords} hint="Leer = egal. Groß- und Kleinschreibung spielt keine Rolle." />
              <Words name="advExcludeWords" label="Darf keines dieser Wörter enthalten" value={a.excludeWords} hint="z. B. Student, Praktikant, Recruiter" />
            </div>
            <Hint>Passt die Überschrift schon in der Suche nicht, wird das Profil gar nicht erst besucht.</Hint>
            <h3 className="text-sm font-semibold">Wenn die Zielgruppe durch ist</h3>
            <div className="space-y-2 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="advOnExhausted" value="melden" defaultChecked={(a.onExhausted ?? "melden") === "melden"} /> Nur im Protokoll melden</label>
              <label className="flex items-center gap-2"><input type="radio" name="advOnExhausted" value="abschalten" defaultChecked={a.onExhausted === "abschalten"} /> Kampagne abschalten und Mail schicken</label>
            </div>
          </Advanced>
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
        <>
        <section className="basis card space-y-4">
          <Hint>Einladung ohne Notiz an Personen, die „Besuchen und Folgen“ besucht hat, frühestens 2 Std. nach dem Besuch. Die Zielgruppe stellst du dort ein.</Hint>
          {limitMode(
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Num name="invitesMin" label="Einladungen je Lauf, von" value={s.invites.min} />
              <Num name="invitesMax" label="bis" value={s.invites.max} />
            </div>,
            "So viele Einladungen, wie das Konto heute verschicken darf (Tages- und Wochenlimit).",
          )}
        </section>
          <Advanced>
            <Check name="advInviteSkipOpen" label="Offene Profile nicht einladen" checked={!!a.inviteSkipOpenProfiles}
              hint="Sinnvoll, wenn „InMail an offene Profile“ an ist: die bekommen dann eine InMail statt einer Einladung." />
            <div>
              <label className="label" htmlFor="advInviteNote">Notiz zur Einladung (optional)</label>
              <textarea className="input min-h-24" id="advInviteNote" name="advInviteNote" maxLength={300} defaultValue={a.inviteNote ?? ""} placeholder="Leer = Einladung ohne Notiz (empfohlen)" />
              <p className="mt-1 text-xs text-slate-500">Höchstens 300 Zeichen, Platzhalter wie {"{{anrede}}"} gehen. Ohne LinkedIn Premium sind nur wenige Notizen im Monat möglich.</p>
            </div>
          </Advanced>
        </>
      )}

      {fn === "zurueckziehen" && (
        <>
        <section className="basis card space-y-4">
          {limitMode(
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4"><Num name="withdrawMax" label="Je Lauf, max." value={s.withdraw.max} /></div>,
            "So viele, wie das Konto am Tag zurückziehen darf.",
          )}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div>
              <label className="label" htmlFor="withdrawOlderThanDays">Einladung älter als (Tage)</label>
              <input className="input" id="withdrawOlderThanDays" name="withdrawOlderThanDays" type="number" min={0} value={withdrawDays}
                onChange={(e) => setWithdrawDays(Number(e.target.value) || 0)} />
            </div>
          </div>
          <WithdrawHint days={withdrawDays} now={now} />
          {!a.withdrawOnlyOwn && <Hint>Achtung: Es werden alle alten offenen Einladungen des Kontos zurückgezogen, auch von Hand verschickte. Einschränken kannst du das unter „Erweitert“.</Hint>}
        </section>
        <Advanced>
          <Check name="advWithdrawOnlyOwn" label="Nur Einladungen zurückziehen, die das Tool verschickt hat" checked={!!a.withdrawOnlyOwn}
            hint="Ohne Haken werden alle alten offenen Einladungen des Kontos zurückgezogen, auch von Hand oder über CompLeadly verschickte." />
        </Advanced>
        </>
      )}

      {fn === "nachricht1" && (
        <>
        <section className="basis card space-y-4">
          <Hint>Geht an neue Kontakte ohne bisherigen Nachrichtenverlauf. Jede Nachricht je Person nur einmal.</Hint>
          {limitMode(
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4"><Num name="message1Max" label="Nachrichten je Lauf, max." value={s.message1.max} /></div>,
            "So viele, wie das Nachrichtenlimit des Kontos heute zulässt (geteilt mit Nachricht 2).",
          )}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="message1MaxAge" label="Vernetzung höchstens (Tage) alt" value={s.message1.maxConnectionAgeDays} />
          </div>
          {textEditor}
        </section>
          <Advanced>
            <Words name="advMessageExcludeWords" label="Nicht senden, wenn Überschrift oder Firma eines dieser Wörter enthält" value={a.messageExcludeWords}
              hint="Gilt für Nachricht 1 und 2. Betroffene Personen bekommen keine Kampagnennachricht." />
          </Advanced>
        </>
      )}

      {fn === "nachricht2" && (
        <>
        <section className="basis card space-y-4">
          <Hint>Nur wenn auf Nachricht 1 keine Antwort kam. Bei jeder Antwort stoppt alles für diese Person.</Hint>
          {limitMode(
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4"><Num name="message2Max" label="Nachrichten je Lauf, max." value={s.message2.max} /></div>,
            "So viele, wie das Nachrichtenlimit des Kontos heute zulässt (geteilt mit Nachricht 1).",
          )}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Num name="message2MinDays" label="Frühestens (Tage) nach Nachricht 1" value={s.message2.minDaysAfterMessage1} />
          </div>
          {textEditor}
        </section>
          <Advanced>
            <Words name="advMessageExcludeWords" label="Nicht senden, wenn Überschrift oder Firma eines dieser Wörter enthält" value={a.messageExcludeWords}
              hint="Gilt für Nachricht 1 und 2. Betroffene Personen bekommen keine Kampagnennachricht." />
          </Advanced>
        </>
      )}

      {fn === "liken" && (
        <section className="card space-y-4">
          <Hint>Liked den neuesten eigenen Beitrag vernetzter Kontakte (höchstens 60 Tage alt), je Person einmal.</Hint>
          {limitMode(
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Num name="likePostsMax" label="Likes je Tag, max." value={s.likePosts?.max ?? 0} />
            </div>,
            "So viele Likes wie das Konto heute Profilbesuche machen darf. CompLeadly macht es genauso; ein eigenes Like-Limit nennt LinkedIn nicht.",
          )}
        </section>
      )}

      {fn === "firmen" && (
        <section className="card space-y-4">
          <Hint>Folgt der aktuellen Firma besuchter Kontakte, je Firma einmal.</Hint>
          {limitMode(
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Num name="followCompanyMax" label="Firmen je Tag, max." value={s.followCompany?.max ?? 0} />
            </div>,
            "So viele Firmen wie das Konto heute Profilbesuche machen darf, höchstens 15 (CompLeadly-Grenze). LinkedIn nennt kein eigenes Limit.",
          )}
        </section>
      )}

      {fn !== "allgemein" && <p className="text-xs text-slate-500">Von Hand: 0 schaltet die Funktion aus. Die Tageslimits des Kontos gelten zusätzlich und haben Vorrang.</p>}
      <div className="sticky bottom-0 z-10 flex items-center gap-3 bg-white/90 py-3 backdrop-blur">
        <button className="btn-primary" disabled={pending}>{pending ? "Speichern …" : "Speichern"}</button>
        {state?.ok && <span className="text-sm text-emerald-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      </div>
    </form>
  );
}
