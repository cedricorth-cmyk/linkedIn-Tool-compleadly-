import { notFound } from "next/navigation";
import { autoLimit } from "@/lib/auto-limits";
import { DEFAULT_WITHDRAW_PER_DAY, todaysLimits } from "@/engine/limits";
import Link from "next/link";
import { and, asc, count, desc, eq, gte, inArray, max, sql } from "drizzle-orm";
import { Target, CalendarClock, Eye, FlaskConical, Gauge, History, ListChecks, Mail, MailPlus, Play, Power, Send, ThumbsUp, Building2, UserPlus, Undo2, Zap } from "lucide-react";
import { db, schema } from "@/db";
import { fmtDateTime } from "@/lib/format";
import { startOfBerlinDay } from "@/engine/time";
import { requireUser } from "@/lib/auth";
import { ownAccount, ownCampaign } from "@/lib/access";
import { deleteCampaign, dryRunCampaign, setCampaignAudience, startRunNow, toggleCampaign } from "../../actions";
import { ConfirmButton } from "@/components/confirm-button";
import { LeadImportForm } from "./form";
import { campaignFunction } from "@/lib/campaign-functions";
import { DEFAULT_ORDER, stepOrder } from "@/lib/step-order";
import { CheckCircle2, ChevronRight, ListOrdered } from "lucide-react";

export default async function CampaignPage({ params, searchParams }: PageProps<"/kampagnen/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = await ownCampaign(user.id, Number(id)).catch(() => null);
  if (!campaign) notFound();
  const account = await ownAccount(user.id, campaign.accountId);
  const fehltRaw = (await searchParams).fehlt;
  const fehlt = typeof fehltRaw === "string" ? fehltRaw.slice(0, 40) : null;
  const since = startOfBerlinDay(new Date());
  const L = schema.logEntries;
  const [todayByAction, [lastLog], [nextRun], bySource, lastByAction] = await Promise.all([
    db.select({ action: L.action, n: count() }).from(L).where(and(eq(L.campaignId, campaign.id), gte(L.createdAt, since))).groupBy(L.action),
    db.select({ at: L.createdAt }).from(L).where(eq(L.campaignId, campaign.id)).orderBy(desc(L.createdAt)).limit(1),
    db.select().from(schema.runs).where(and(eq(schema.runs.campaignId, campaign.id), inArray(schema.runs.status, ["geplant", "laeuft"]))).orderBy(asc(schema.runs.plannedAt)).limit(1),
    // Einladungen an Profilbesucher getrennt zählen (gleiche Protokoll-Aktion wie „Vernetzen“)
    db.select({ n: count() }).from(L).innerJoin(schema.leads, eq(L.leadId, schema.leads.id))
      .where(and(eq(L.campaignId, campaign.id), gte(L.createdAt, since), eq(L.action, "Einladung gesendet"), eq(schema.leads.source, "profilbesucher"))),
    db.select({ action: L.action, at: max(L.createdAt) }).from(L).where(eq(L.campaignId, campaign.id)).groupBy(L.action),
  ]);
  const [audiences, [aud], [found]] = await Promise.all([
    db.select({ id: schema.targetAudiences.id, name: schema.targetAudiences.name, links: sql<number>`cardinality(${schema.targetAudiences.searchUrls})::int` })
      .from(schema.targetAudiences).where(eq(schema.targetAudiences.accountId, campaign.accountId)).orderBy(asc(schema.targetAudiences.name)),
    campaign.audienceId ? db.select({ id: schema.targetAudiences.id, name: schema.targetAudiences.name }).from(schema.targetAudiences).where(eq(schema.targetAudiences.id, campaign.audienceId)) : Promise.resolve([]),
    db.select({ n: count(), open: sql<number>`count(*) filter (where ${schema.leads.status} = 'neu' and ${schema.leads.skipReason} is null)::int` })
      .from(schema.leads).where(eq(schema.leads.campaignId, campaign.id)),
  ]);
  const visitorInvites = bySource[0]?.n ?? 0;
  const doneToday = (key: string, action?: string) => {
    if (!action) return 0;
    const n = todayByAction.find((x) => x.action === action)?.n ?? 0;
    if (key === "profilbesucher") return visitorInvites;
    if (key === "einladen") return Math.max(0, n - visitorInvites);
    return n;
  };
  const lastAt = (action?: string) => lastByAction.find((x) => x.action === action)?.at ?? null;
  const t = (a: string) => todayByAction.find((x) => x.action === a)?.n ?? 0;
  const s = campaign.settings;
  const todayLimits = todaysLimits(account.limits, account.rampStartedAt, new Date());
  const withdrawPerDay = account.limits.withdrawPerDay ?? DEFAULT_WITHDRAW_PER_DAY;
  /** Tageslimit je Funktion: automatisch aus dem Konto oder von Hand */
  const limitOf = (key: string, manual: number) => autoLimit(key, s, todayLimits, withdrawPerDay) ?? manual;
  const steps = [
    { a: "profilbesucher", name: "Profilbesucher einladen", Icon: UserPlus, max: s.visitorInvites.max, done: 0 },
    { a: "besuchen", name: "Besuchen & Folgen", Icon: Eye, max: limitOf("besuchen", s.visitFollow.max), done: t("Profil besucht") },
    { a: "inmail", name: "InMail an offene Profile", Icon: MailPlus, max: s.inmail?.max ?? 0, done: t("InMail gesendet") },
    { a: "einladen", name: "Vernetzen", Icon: UserPlus, max: limitOf("einladen", s.invites.max) + s.visitorInvites.max, done: t("Einladung gesendet") },
    { a: "zurueckziehen", name: "Einladungen zurückziehen", Icon: Undo2, max: limitOf("zurueckziehen", s.withdraw.max), done: t("Einladung zurückgezogen") },
    { a: "nachricht1", name: "Nachricht 1", Icon: Send, max: limitOf("nachricht1", s.message1.max), done: t("Nachricht 1 gesendet") },
    { a: "nachricht2", name: "Nachricht 2", Icon: Mail, max: limitOf("nachricht2", s.message2.max), done: t("Nachricht 2 gesendet") },
    { a: "liken", name: "Beiträge liken", Icon: ThumbsUp, max: s.likePosts?.max ?? 0, done: t("Beitrag geliked") },
    { a: "firmen", name: "Unternehmensseiten folgen", Icon: Building2, max: s.followCompany?.max ?? 0, done: t("Unternehmensseite gefolgt") },
  ].filter((x, i) => i !== 0);
  const active = steps.filter((x) => x.max > 0);
  // Nur echte LinkedIn-Aktionen zählen, keine Verwaltungseinträge wie „Kampagne angelegt“
  const LINKEDIN_ACTIONS = new Set(["Profil besucht", "Gefolgt", "InMail gesendet", "Einladung gesendet", "Einladung zurückgezogen",
    "Nachricht 1 gesendet", "Nachricht 2 gesendet", "Beitrag geliked", "Unternehmensseite gefolgt"]);
  const actionsToday = todayByAction.filter((x) => LINKEDIN_ACTIONS.has(x.action)).reduce((a, x) => a + x.n, 0);
  const planToday = active.reduce((a, x) => a + x.max, 0);
  const progress = Math.min(100, Math.round((actionsToday / Math.max(1, planToday)) * 100));
  // Funktionsliste in der Reihenfolge der Kampagne (mehrfach eingeplante Funktionen als weitere Durchgänge)
  const order = stepOrder(s);
  const passes = new Map<string, number>();
  const listRows = [
    { f: campaignFunction("allgemein")!, rowKey: "allgemein", pass: 1, planned: true },
    ...order.map((k, i) => {
      const pass = (passes.get(k) ?? 0) + 1;
      passes.set(k, pass);
      return { f: campaignFunction(k)!, rowKey: `${k}-${i}`, pass, planned: true };
    }),
    ...DEFAULT_ORDER.filter((k) => !order.includes(k)).map((k) => ({ f: campaignFunction(k)!, rowKey: `${k}-x`, pass: 1, planned: false })),
  ];
  const tiles = [
    { label: "Schritte", value: `${active.length} / ${steps.length}`, note: "aktiviert", Icon: ListChecks },
    { label: "Fortschritt heute", value: `${progress} %`, Icon: Gauge, bar: progress },
    { label: "Aktionen heute", value: String(actionsToday), Icon: Zap },
    { label: "Letzte Aktivität", value: lastLog ? fmtDateTime(lastLog.at) : "–", Icon: History },
    { label: "Nächste Ausführung", value: nextRun ? (nextRun.status === "laeuft" ? "läuft gerade" : fmtDateTime(nextRun.plannedAt)) : campaign.active ? "wird geplant" : "gestoppt", Icon: CalendarClock },
  ];

  return (
    <div className="space-y-4">
      <nav className="text-sm text-slate-500"><Link href="/kampagnen" className="font-semibold text-brand">Kampagnen</Link> › {campaign.name}</nav>
      <section className="card space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand"><Send size={22} /></span>
            <div>
              <h1 className="h1">{campaign.name}</h1>
              <p className="max-w-xl text-sm text-slate-500">Tippe auf eine Funktion, um sie einzustellen.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!account.paused && <form action={startRunNow.bind(null, campaign.id)}><button className="btn-go"><Play size={16} /> Jetzt laufen lassen</button></form>}
            <form action={dryRunCampaign.bind(null, campaign.id)}><button className="btn-secondary"><FlaskConical size={16} /> Probelauf</button></form>
            <form action={toggleCampaign.bind(null, campaign.id)}><button className={campaign.active ? "btn-danger" : "btn-primary"}><Power size={16} /> {campaign.active ? "Stoppen" : "Aktivieren"}</button></form>
          </div>
        </div>
        <div className="hidden gap-3 md:grid md:grid-cols-5">
          {tiles.map((x) => (
            <div key={x.label} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand"><x.Icon size={17} /></span>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{x.label}</p>
                <p className="truncate text-base font-bold">{x.value}</p>
                {x.bar !== undefined && <div className="mt-1 h-1 w-full rounded-full bg-slate-200"><div className="h-1 rounded-full bg-brand" style={{ width: `${x.bar}%` }} /></div>}
                {x.note && <p className="text-[11px] text-slate-500">{x.note}</p>}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className={`card space-y-3 ${aud ? "" : "ring-2 ring-amber-300"}`}>
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand"><Target size={19} /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Zielgruppe: wen spricht diese Kampagne an?</h2>
            {aud ? (
              <p className="text-sm text-slate-600">
                <Link href={`/zielgruppen/${aud.id}`} className="font-semibold">{aud.name}</Link>
                {" "}· {campaign.searchUrls.length} Suchlink{campaign.searchUrls.length === 1 ? "" : "s"}
                {campaign.searchExhaustedAt ? " · alle durchsucht" : campaign.searchUrls.length ? ` · Suchlink ${Math.min(campaign.searchIndex + 1, campaign.searchUrls.length)} in Arbeit` : ""}
                {` · ${found?.n ?? 0} Personen gefunden, ${found?.open ?? 0} noch offen`}
              </p>
            ) : (
              <p className="text-sm text-amber-800">Noch keine Zielgruppe gewählt. Ohne Zielgruppe findet die Kampagne keine neuen Personen zum Besuchen.</p>
            )}
          </div>
          {aud && <Link href={`/zielgruppen/${aud.id}`} className="hidden shrink-0 items-center gap-1 text-sm sm:inline-flex">Ansehen <ChevronRight size={15} /></Link>}
        </div>
        <form action={setCampaignAudience.bind(null, campaign.id)} className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="audienceId">Zielgruppe wählen</label>
          <select className="input w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-md" id="audienceId" name="audienceId" defaultValue={campaign.audienceId ?? ""}>
            <option value="">Keine Zielgruppe</option>
            {audiences.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.links} Suchlink{a.links === 1 ? "" : "s"})</option>)}
          </select>
          <button className="btn-secondary">Zielgruppe übernehmen</button>
        </form>
        <p className="text-xs text-slate-500">
          Eine Zielgruppe ist eine Liste von LinkedIn-Suchen. Die Kampagne besucht daraus Personen und lädt sie ein. Beim Wechseln beginnt die Suche wieder beim ersten Link.
          Neue Zielgruppen legst du unter <Link href="/zielgruppen">Zielgruppen</Link> an.
        </p>
      </section>
      {fehlt && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">Aktivieren geht erst, wenn {fehlt} einen Text hat (oder der Schritt auf 0 steht).</p>}
      {!fehlt && !campaign.active && (!campaign.message1.trim() || !campaign.message2.trim()) && (
        <p className="mb-4 rounded-md bg-slate-50 p-3 text-sm text-slate-600">Bitte bei Kampagnennachricht 1 und 2 die Texte für diese Kampagne eintragen.</p>
      )}
      <section className="card overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <h2 className="font-semibold">Funktionen</h2>
          <Link href={`/kampagnen/${campaign.id}/reihenfolge`} className="inline-flex items-center gap-1 text-sm"><ListOrdered size={15} /> Reihenfolge ändern</Link>
        </div>
        <ul>
          {listRows.map(({ f, rowKey, pass, planned }) => {
            if (pass > 1) {
              return (
                <li key={rowKey} className="border-b border-slate-100 last:border-b-0">
                  <Link href={`/kampagnen/${campaign.id}/${f.key}`} className="flex items-center gap-3 px-4 py-2 pl-16 text-sm !text-slate-600 hover:bg-slate-50">
                    <span className="flex-1">{f.name} · {pass}. Durchgang (gleiche Einstellungen, holt Rest nach)</span>
                    <ChevronRight size={16} className="text-slate-400" aria-hidden />
                  </Link>
                </li>
              );
            }
            const auto = autoLimit(f.key, s, todayLimits, withdrawPerDay);
            const limit = auto ?? (f.max ? f.max(campaign.settings) : 0);
            const off = f.max ? limit <= 0 || !planned : false;
            const done = doneToday(f.key, f.action);
            const pct = limit > 0 ? Math.min(100, Math.round((done / limit) * 100)) : 0;
            const last = lastAt(f.action);
            const exhausted = f.key === "besuchen" && campaign.searchExhaustedAt;
            const status = !f.max ? null : off ? "Aus" : exhausted ? "Zielgruppe abgearbeitet" : done >= limit ? "Tagespensum erreicht" : done > 0 ? "Läuft heute" : "Heute noch nichts";
            return (
              <li key={rowKey} className="border-b border-slate-100 last:border-b-0">
                <Link href={`/kampagnen/${campaign.id}/${f.key}`} className="flex items-center gap-3 px-4 py-3 !text-slate-800 hover:bg-slate-50">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${off ? "bg-slate-100 text-slate-400" : "bg-emerald-50 text-emerald-600"}`}><f.Icon size={17} /></span>
                  <span className="min-w-0 flex-1">
                    <span className={`block font-semibold ${off ? "text-slate-400" : ""}`}>{f.name}</span>
                    {status && !off && (
                      <span className="flex items-center gap-1 text-xs text-slate-500">
                        {(done >= limit || exhausted) && <CheckCircle2 size={12} className="text-emerald-600" aria-hidden />}
                        {status}{last ? ` · zuletzt ${fmtDateTime(last)}` : ""}
                      </span>
                    )}
                  </span>
                  {f.max && !off && (
                    <span className="hidden w-48 shrink-0 sm:block">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 flex-1 rounded-full bg-slate-100"><span className={`block h-1.5 rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${pct}%` }} /></span>
                        <span className="w-10 whitespace-nowrap text-right text-xs font-semibold text-slate-600">{pct} %</span>
                      </span>
                      <span className="block text-[11px] text-slate-500">heute {done} {f.unit} · Limit {limit}{auto != null && " (auto)"}</span>
                    </span>
                  )}
                  {f.max && !off && <span className="text-xs font-semibold text-slate-600 sm:hidden">{done}/{limit}</span>}
                  {off && <span className="text-xs text-slate-400">{planned ? "aus" : "nicht in der Reihenfolge"}</span>}
                  <ChevronRight size={18} className="text-slate-400" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="card space-y-2">
        <h2 className="font-semibold">Leads importieren</h2>
        <p className="text-sm text-slate-600">
          CSV-Datei mit einer Spalte für die LinkedIn-Profiladresse, optional Vorname, Nachname, Firma, Position.
          Die Personen werden wie Treffer aus der Suche behandelt: erst besucht, dann eingeladen. Bekannte und gesperrte Personen werden übersprungen.
        </p>
        <LeadImportForm campaignId={campaign.id} />
      </section>
      <form action={deleteCampaign.bind(null, campaign.id)} className="mt-8 border-t border-slate-200 pt-4">
        <ConfirmButton className="btn-danger" message="Kampagne wirklich löschen? Die Leads bleiben erhalten.">Kampagne löschen</ConfirmButton>
      </form>
    </div>
  );
}
