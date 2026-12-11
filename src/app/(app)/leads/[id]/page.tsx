import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { ownAccount, ownLead } from "@/lib/access";
import { fmtDateTime, SOURCE_LABEL } from "@/lib/format";
import { renderMessage, salutation } from "@/lib/salutation";
import { StatusBadge } from "@/components/badges";
import { blockLead, deleteLeadData, setGender, simulateReply } from "../../actions";
import { ConfirmButton } from "@/components/confirm-button";

export default async function LeadPage({ params }: PageProps<"/leads/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const lead = await ownLead(user.id, Number(id)).catch(() => null);
  if (!lead) notFound();

  const account = await ownAccount(user.id, lead.accountId);
  const [history, log, [campaign]] = await Promise.all([
    db.select().from(schema.messages).where(eq(schema.messages.leadId, lead.id)).orderBy(asc(schema.messages.sentAt)),
    db.select().from(schema.logEntries).where(eq(schema.logEntries.leadId, lead.id)).orderBy(desc(schema.logEntries.createdAt)),
    lead.campaignId
      ? db.select().from(schema.campaigns).where(eq(schema.campaigns.id, lead.campaignId))
      : Promise.resolve([]),
  ]);

  const steps: [string, Date | null][] = [
    ["Besucht", lead.visitedAt], ["Eingeladen", lead.invitedAt], ["Zurückgezogen", lead.withdrawnAt],
    ["Vernetzt", lead.connectedAt], ["Nachricht 1", lead.message1At], ["Nachricht 2", lead.message2At],
    ["Antwort", lead.repliedAt],
  ];
  const stopped = lead.status === "geantwortet" || lead.status === "gesperrt";

  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/leads" className="text-sm underline">← Leads</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1 mb-0">{lead.firstName} {lead.lastName}</h1>
        <StatusBadge status={lead.status} />
      </div>
      <p className="text-sm text-slate-600">
        {lead.headline}{lead.company && ` · ${lead.company}`} ·{" "}
        <a href={lead.profileUrl} target="_blank" rel="noreferrer" className="underline">LinkedIn-Profil</a> ·{" "}
        {SOURCE_LABEL[lead.source]}{campaign && ` · ${campaign.name}`}
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <p className="label">Ablauf</p>
          <ul className="text-sm">
            {steps.map(([label, at]) => (
              <li key={label} className={at ? "" : "text-slate-400"}>{at ? "✓" : "○"} {label}{at && `: ${fmtDateTime(at)}`}</li>
            ))}
          </ul>
          {stopped && <p className="mt-2 text-sm font-medium text-amber-700">Automatik für diese Person gestoppt.</p>}
          {lead.skipReason && <p className="mt-2 text-sm text-slate-600">Ausgelassen: {lead.skipReason}</p>}
        </div>
        <div className="card space-y-3">
          <form action={setGender.bind(null, lead.id)} className="flex items-end gap-2">
            <div className="flex-1">
              <label className="label" htmlFor="gender">Geschlecht (für die Anrede)</label>
              <select className="input" id="gender" name="gender" defaultValue={lead.gender ?? ""}>
                <option value="">Unsicher (nicht raten)</option>
                <option value="m">Herr</option>
                <option value="w">Frau</option>
              </select>
            </div>
            <button className="btn-secondary">Speichern</button>
          </form>
          <p className="text-sm">Anrede: <strong>Hallo {salutation(lead)},</strong></p>
          {lead.status !== "gesperrt" && (
            <form action={blockLead.bind(null, lead.id)} className="flex items-end gap-2">
              <div className="flex-1">
                <label className="label" htmlFor="reason">Dauerhaft sperren (Absage, Widerspruch)</label>
                <input className="input" id="reason" name="reason" placeholder="Grund, z. B. Absage" />
              </div>
              <button className="btn-danger">Sperren</button>
            </form>
          )}
        </div>
      </div>

      <div className="card">
        <p className="label">Nachrichtenverlauf</p>
        <div className="space-y-2">
          {history.map((m) => (
            <div key={m.id} className={`max-w-[85%] rounded-lg p-3 text-sm ${m.direction === "raus" ? "ml-auto bg-[#0f3d5c] text-white" : "bg-slate-100"}`}>
              <div className="whitespace-pre-wrap">{m.body}</div>
              <div className={`mt-1 text-xs ${m.direction === "raus" ? "text-white/70" : "text-slate-500"}`}>{fmtDateTime(m.sentAt)}</div>
            </div>
          ))}
          {history.length === 0 && <p className="text-sm text-slate-500">Noch keine Nachrichten.</p>}
        </div>
        {!stopped && !account.liveEnabled && (
          <form action={simulateReply.bind(null, lead.id)} className="mt-4 flex gap-2 border-t border-slate-100 pt-3">
            <input className="input" name="body" placeholder="Test: Antwort der Person simulieren" />
            <button className="btn-secondary whitespace-nowrap">Antwort simulieren</button>
          </form>
        )}
      </div>

      {campaign && !lead.message1At && !stopped && (
        <div className="card">
          <p className="label">So würde Nachricht 1 aussehen</p>
          <div className="whitespace-pre-wrap text-sm">{renderMessage(campaign.message1, lead, account.senderName)}</div>
        </div>
      )}

      <div className="card">
        <p className="label">Protokoll zu dieser Person</p>
        <ul className="text-sm">
          {log.map((e) => <li key={e.id}><span className="text-slate-500">{fmtDateTime(e.createdAt)}</span> {e.action}{e.detail && `: ${e.detail}`}</li>)}
          {log.length === 0 && <li className="text-slate-500">Keine Einträge.</li>}
        </ul>
      </div>

      <div className="card space-y-2">
        <p className="label">Datenschutz (DSGVO)</p>
        <p className="text-sm text-slate-600">
          Auskunft: alle gespeicherten Daten als Datei. Löschen: entfernt Lead, Verlauf und Namen im Protokoll. Ein Sperrlisten-Eintrag ohne Namen bleibt, damit die Person nie wieder angeschrieben wird.
        </p>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/leads/${lead.id}/export`} className="btn-secondary">Auskunft herunterladen</a>
          <form action={deleteLeadData.bind(null, lead.id)}>
            <ConfirmButton className="btn-danger" message="Alle Daten zu dieser Person endgültig löschen?">Daten löschen</ConfirmButton>
          </form>
        </div>
      </div>
    </div>
  );
}
