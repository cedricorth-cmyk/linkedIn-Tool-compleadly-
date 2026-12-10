import Link from "next/link";
import { and, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { fmtDateTime } from "@/lib/format";
import { blockLead, handleReply } from "../actions";

const { leads, messages } = schema;

export default async function RepliesPage({ searchParams }: PageProps<"/antworten">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const showDone = (await searchParams).erledigt === "1";

  const rows = await db.select().from(leads).where(and(
    eq(leads.accountId, account.id),
    isNotNull(leads.repliedAt),
    showDone ? isNotNull(leads.replyHandledAt) : isNull(leads.replyHandledAt),
  )).orderBy(desc(leads.repliedAt)).limit(100);

  const inbound = rows.length
    ? await db.select().from(messages)
      .where(and(inArray(messages.leadId, rows.map((r) => r.id)), eq(messages.direction, "rein")))
      .orderBy(desc(messages.sentAt))
    : [];
  const lastReply = new Map<number, (typeof inbound)[number]>();
  for (const m of inbound) if (!lastReply.has(m.leadId)) lastReply.set(m.leadId, m);

  return (
    <div className="max-w-4xl">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="h1 mb-0">Antworten</h1>
        <Link href={showDone ? "/antworten" : "/antworten?erledigt=1"} className="text-sm underline">
          {showDone ? "Offene zeigen" : "Erledigte zeigen"}
        </Link>
      </div>
      <p className="mb-4 text-sm text-slate-600">
        Bei jeder Antwort stoppt die Automatik für diese Person sofort. Hier entscheidest du, wie es weitergeht.
      </p>
      <div className="space-y-3">
        {rows.map((l) => {
          const m = lastReply.get(l.id);
          return (
            <div key={l.id} className="card space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/leads/${l.id}`} className="font-semibold text-[#0f3d5c] underline">{l.firstName} {l.lastName}</Link>
                <span className="text-xs text-slate-500">{l.company} · {fmtDateTime(l.repliedAt)}</span>
              </div>
              {m && <p className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{m.body}</p>}
              {!showDone && (
                <div className="flex flex-wrap gap-2">
                  <form action={handleReply.bind(null, l.id)}>
                    <button className="btn-primary">Erledigt, an HubSpot übergeben</button>
                  </form>
                  <form action={blockLead.bind(null, l.id)}>
                    <input type="hidden" name="reason" value="Absage per Antwort" />
                    <button className="btn-secondary">Absage: dauerhaft sperren</button>
                  </form>
                </div>
              )}
              {showDone && (
                <p className="text-xs text-slate-500">
                  {l.status === "gesperrt" ? "Gesperrt" : `An HubSpot übergeben: ${fmtDateTime(l.handedToHubspotAt)}`}
                </p>
              )}
            </div>
          );
        })}
        {rows.length === 0 && <p className="text-slate-500">{showDone ? "Noch nichts erledigt." : "Keine offenen Antworten."}</p>}
      </div>
    </div>
  );
}
