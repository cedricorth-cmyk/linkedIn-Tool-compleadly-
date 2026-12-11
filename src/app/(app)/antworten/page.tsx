import Link from "next/link";
import { and, asc, desc, eq, ilike, or } from "drizzle-orm";
import { ArrowLeft, ExternalLink, Search } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { salutation } from "@/lib/salutation";
import { isLive } from "@/engine/providers";
import { StatusBadge } from "@/components/badges";
import { blockLead, handleReply } from "../actions";
import { ReplyBox } from "./reply-box";

const { leads, messages, campaigns } = schema;
const FILTERS = [["offen", "Offen"], ["alle", "Alle Chats"], ["erledigt", "Erledigt"]] as const;
type Filter = (typeof FILTERS)[number][0];

/** Posteingang wie Smart Chat in CompLeadly: Liste, Verlauf mit Antwortfeld, Infos zur Person */
export default async function InboxPage({ searchParams }: PageProps<"/antworten">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const filter: Filter = (["offen", "alle", "erledigt"] as const).find((f) => f === str("filter")) ?? (str("erledigt") === "1" ? "erledigt" : "offen");
  const q = str("q").trim();
  const selectedId = Number(str("id")) || null;

  // Letzte Nachricht je Person (eine Zeile je Chat)
  const last = await db.selectDistinctOn([messages.leadId], {
    leadId: messages.leadId, body: messages.body, sentAt: messages.sentAt, direction: messages.direction,
    firstName: leads.firstName, lastName: leads.lastName, company: leads.company, repliedAt: leads.repliedAt, handledAt: leads.replyHandledAt, status: leads.status,
  }).from(messages).innerJoin(leads, eq(messages.leadId, leads.id))
    .where(and(eq(leads.accountId, account.id), q ? or(ilike(leads.firstName, `%${q}%`), ilike(leads.lastName, `%${q}%`), ilike(leads.company, `%${q}%`)) : undefined))
    .orderBy(messages.leadId, desc(messages.sentAt));
  const isOpen = (c: (typeof last)[number]) => !!c.repliedAt && !c.handledAt;
  const list = last
    .filter((c) => filter === "alle" ? true : filter === "offen" ? isOpen(c) : !!c.handledAt)
    .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime()).slice(0, 200);
  const openCount = last.filter(isOpen).length;
  const selId = selectedId ?? null;

  const [lead] = selId ? await db.select().from(leads).where(and(eq(leads.id, selId), eq(leads.accountId, account.id))) : [];
  const [history, [campaign]] = lead
    ? await Promise.all([
      db.select().from(messages).where(eq(messages.leadId, lead.id)).orderBy(asc(messages.sentAt)),
      lead.campaignId ? db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns).where(eq(campaigns.id, lead.campaignId)) : Promise.resolve([]),
    ])
    : [[], []];
  const href = (p: Record<string, string | number | null>) => {
    const u = new URLSearchParams({ filter, ...(q && { q }) });
    for (const [k, v] of Object.entries(p)) if (v == null) u.delete(k); else u.set(k, String(v));
    return `/antworten?${u}`;
  };
  const live = isLive(account);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="h1 mb-0">Antworten</h1>
        <p className="text-sm text-slate-500">Bei jeder Antwort stoppt die Automatik für diese Person sofort.</p>
      </div>
      <div className="grid gap-3 lg:grid-cols-[320px_1fr_260px]">
        {/* Liste */}
        <section className={`card flex min-w-0 flex-col p-0 ${lead ? "hidden lg:flex" : ""}`}>
          <div className="space-y-2 border-b border-slate-100 p-3">
            <div className="flex gap-1 text-sm">
              {FILTERS.map(([f, l]) => (
                <Link key={f} href={`/antworten?${new URLSearchParams({ filter: f, ...(q && { q }) })}`}
                  className={`rounded-md px-2.5 py-1 ${filter === f ? "bg-brand !text-white" : "!text-slate-600 hover:bg-slate-100"}`}>
                  {l}{f === "offen" && openCount > 0 && <span className="ml-1 rounded-full bg-orange-500 px-1.5 text-xs text-white">{openCount}</span>}
                </Link>
              ))}
            </div>
            <form className="relative">
              <input type="hidden" name="filter" value={filter} />
              <Search size={15} className="absolute left-2.5 top-2.5 text-slate-400" aria-hidden />
              <input className="input pl-8" name="q" defaultValue={q} placeholder="Name oder Firma suchen" />
            </form>
          </div>
          <ul className="max-h-[70vh] overflow-y-auto">
            {list.map((c) => (
              <li key={c.leadId}>
                <Link href={href({ id: c.leadId })}
                  className={`block border-b border-slate-100 px-3 py-2.5 !text-slate-800 hover:bg-slate-50 ${c.leadId === selId ? "bg-brand-soft" : ""}`}>
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate font-semibold">{isOpen(c) && <span className="mr-1.5 inline-block size-2 rounded-full bg-orange-500 align-middle" />}{c.firstName} {c.lastName}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">{fmtRelative(c.sentAt)}</span>
                  </span>
                  {c.company && <span className="block truncate text-xs text-slate-500">{c.company}</span>}
                  <span className="mt-0.5 block truncate text-sm text-slate-600">{c.direction === "raus" ? "Du: " : ""}{c.body}</span>
                </Link>
              </li>
            ))}
            {list.length === 0 && <li className="p-4 text-sm text-slate-500">{filter === "offen" ? "Keine offenen Antworten." : "Keine Chats gefunden."}</li>}
          </ul>
        </section>

        {/* Verlauf */}
        <section className={`card flex min-h-[50vh] min-w-0 flex-col ${lead ? "" : "hidden lg:flex"}`}>
          {!lead ? (
            <p className="m-auto text-sm text-slate-400">Links einen Chat auswählen.</p>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Link href={href({ id: null })} className="lg:hidden" aria-label="Zurück zur Liste"><ArrowLeft size={18} /></Link>
                <div className="min-w-0 flex-1">
                  <Link href={`/leads/${lead.id}`} className="font-semibold !text-slate-800">{lead.firstName} {lead.lastName}</Link>
                  <p className="truncate text-xs text-slate-500">{lead.headline}</p>
                </div>
                <StatusBadge status={lead.status} />
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto py-3">
                {history.map((m) => (
                  <div key={m.id} className={`max-w-[85%] rounded-lg p-3 text-sm ${m.direction === "raus" ? "ml-auto bg-[#0f3d5c] text-white" : "bg-slate-100"}`}>
                    <div className="whitespace-pre-wrap">{m.body}</div>
                    <div className={`mt-1 text-xs ${m.direction === "raus" ? "text-white/70" : "text-slate-500"}`}>
                      {fmtDateTime(m.sentAt)}{m.direction === "raus" && ` · ${m.kind === "manuell" ? "von dir" : m.kind === "nachricht1" ? "Nachricht 1" : m.kind === "nachricht2" ? "Nachricht 2" : "InMail"}`}
                    </div>
                  </div>
                ))}
              </div>
              {lead.status === "gesperrt"
                ? <p className="border-t border-slate-100 pt-3 text-sm text-red-700">Diese Person ist gesperrt und wird nicht mehr angeschrieben.</p>
                : <ReplyBox leadId={lead.id} name={`${lead.firstName} ${lead.lastName}`} live={live} />}
              <div className="mt-2 flex flex-wrap gap-2">
                {lead.repliedAt && !lead.replyHandledAt && (
                  <form action={handleReply.bind(null, lead.id)}><button className="btn-secondary">Als erledigt markieren</button></form>
                )}
                {lead.status !== "gesperrt" && (
                  <form action={blockLead.bind(null, lead.id)}>
                    <input type="hidden" name="reason" value="Absage per Antwort" />
                    <button className="btn-secondary !text-red-700">Absage: dauerhaft sperren</button>
                  </form>
                )}
              </div>
            </>
          )}
        </section>

        {/* Infos zur Person */}
        {lead && (
          <aside className="card space-y-2 text-sm">
            <p className="font-semibold">Zur Person</p>
            {lead.company && <p><span className="text-slate-500">Firma:</span> {lead.company}</p>}
            <p><span className="text-slate-500">Anrede:</span> Hallo {salutation(lead)},</p>
            {campaign && <p><span className="text-slate-500">Kampagne:</span> <Link href={`/kampagnen/${campaign.id}`}>{campaign.name}</Link></p>}
            {lead.connectedAt && <p><span className="text-slate-500">Vernetzt:</span> {fmtDateTime(lead.connectedAt)}</p>}
            {lead.note && <p className="whitespace-pre-wrap rounded-md bg-amber-50 p-2 text-xs">{lead.note}</p>}
            <div className="flex flex-col gap-1 pt-1">
              <a href={lead.profileUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">LinkedIn-Profil <ExternalLink size={12} /></a>
              <Link href={`/leads/${lead.id}`}>Notiz und Anrede bearbeiten</Link>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
