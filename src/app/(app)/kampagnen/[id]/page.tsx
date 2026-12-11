import { notFound } from "next/navigation";
import Link from "next/link";
import { and, asc, count, desc, eq, gte, inArray } from "drizzle-orm";
import { Ban, CalendarClock, Eye, FlaskConical, Gauge, History, ListChecks, Mail, MailPlus, Play, Power, Send, ThumbsUp, Building2, UserPlus, Undo2, Zap } from "lucide-react";
import { db, schema } from "@/db";
import { fmtDateTime } from "@/lib/format";
import { startOfBerlinDay } from "@/engine/time";
import { requireUser } from "@/lib/auth";
import { ownAccount, ownCampaign } from "@/lib/access";
import { deleteCampaign, dryRunCampaign, startRunNow, toggleCampaign } from "../../actions";
import { ConfirmButton } from "@/components/confirm-button";
import { CampaignForm, LeadImportForm } from "./form";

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
  const [todayByAction, [lastLog], [nextRun]] = await Promise.all([
    db.select({ action: L.action, n: count() }).from(L).where(and(eq(L.campaignId, campaign.id), gte(L.createdAt, since))).groupBy(L.action),
    db.select({ at: L.createdAt }).from(L).where(eq(L.campaignId, campaign.id)).orderBy(desc(L.createdAt)).limit(1),
    db.select().from(schema.runs).where(and(eq(schema.runs.campaignId, campaign.id), inArray(schema.runs.status, ["geplant", "laeuft"]))).orderBy(asc(schema.runs.plannedAt)).limit(1),
  ]);
  const t = (a: string) => todayByAction.find((x) => x.action === a)?.n ?? 0;
  const s = campaign.settings;
  const steps = [
    { a: "profilbesucher", name: "Profilbesucher einladen", Icon: UserPlus, max: s.visitorInvites.max, done: 0 },
    { a: "besuchen", name: "Besuchen & Folgen", Icon: Eye, max: s.visitFollow.max, done: t("Profil besucht") },
    { a: "inmail", name: "InMail an offene Profile", Icon: MailPlus, max: s.inmail?.max ?? 0, done: t("InMail gesendet") },
    { a: "einladen", name: "Vernetzen", Icon: UserPlus, max: s.invites.max + s.visitorInvites.max, done: t("Einladung gesendet") },
    { a: "zurueckziehen", name: "Einladungen zurückziehen", Icon: Undo2, max: s.withdraw.max, done: t("Einladung zurückgezogen") },
    { a: "nachricht1", name: "Nachricht 1", Icon: Send, max: s.message1.max, done: t("Nachricht 1 gesendet") },
    { a: "nachricht2", name: "Nachricht 2", Icon: Mail, max: s.message2.max, done: t("Nachricht 2 gesendet") },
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
              <p className="max-w-xl text-sm text-slate-500">Die Schritte laufen je Lauf von oben nach unten, innerhalb der Tageslimits des Kontos.</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {!account.paused && <form action={startRunNow.bind(null, campaign.id)}><button className="btn-go"><Play size={16} /> Jetzt laufen lassen</button></form>}
            <form action={dryRunCampaign.bind(null, campaign.id)}><button className="btn-secondary"><FlaskConical size={16} /> Probelauf</button></form>
            <form action={toggleCampaign.bind(null, campaign.id)}><button className={campaign.active ? "btn-danger" : "btn-primary"}><Power size={16} /> {campaign.active ? "Stoppen" : "Aktivieren"}</button></form>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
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
        <div className="overflow-x-auto">
          <table className="table min-w-[640px]">
            <thead><tr><th className="w-10">#</th><th>Funktion</th><th>Status</th><th>Fortschritt heute</th><th>Limit je Lauf</th><th></th></tr></thead>
            <tbody>
              {steps.map((x, i) => {
                const pct = x.max ? Math.min(100, Math.round((x.done / x.max) * 100)) : 0;
                return (
                  <tr key={x.name} className={x.max ? "" : "opacity-50"}>
                    <td className="font-semibold">{i + 1}</td>
                    <td><a href={`#schritt-${x.a}`} className="flex items-center gap-3 font-semibold !text-slate-800 hover:underline"><span className="grid size-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600"><x.Icon size={16} /></span>{x.name}</a></td>
                    <td className="text-xs">{x.max ? (pct >= 100 ? "Tagespensum erreicht" : "aktiv") : <span className="inline-flex items-center gap-1"><Ban size={12} /> aus</span>}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-32 rounded-full bg-slate-200"><div className={`h-1.5 rounded-full ${pct >= 100 ? "bg-ok" : "bg-brand"}`} style={{ width: `${pct}%` }} /></div>
                        <span className="text-xs font-semibold">{x.done}</span>
                      </div>
                    </td>
                    <td className="text-xs text-slate-600">{x.max || "–"}</td>
                    <td><a href={`#schritt-${x.a}`} className="text-xs">Einstellungen</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {fehlt && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">Aktivieren geht erst, wenn {fehlt} einen Text hat (oder der Schritt auf 0 steht).</p>}
      {!fehlt && !campaign.active && (!campaign.message1.trim() || !campaign.message2.trim()) && (
        <p className="mb-4 rounded-md bg-slate-50 p-3 text-sm text-slate-600">Bitte unten bei Nachricht 1 und Nachricht 2 die Texte für diese Kampagne eintragen.</p>
      )}
      <CampaignForm campaign={campaign} senderName={account.senderName} />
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
