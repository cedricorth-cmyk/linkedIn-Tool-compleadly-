import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { ownLead } from "@/lib/access";

/** DSGVO-Auskunft: alle gespeicherten Daten zu einer Person als JSON-Datei */
export async function GET(_req: Request, ctx: RouteContext<"/api/leads/[id]/export">) {
  const user = await requireUser();
  const { id } = await ctx.params;
  const lead = await ownLead(user.id, Number(id)).catch(() => null);
  if (!lead) return new Response("Nicht gefunden", { status: 404 });
  const [history, log, blocked] = await Promise.all([
    db.select().from(schema.messages).where(eq(schema.messages.leadId, lead.id)).orderBy(asc(schema.messages.sentAt)),
    db.select({ at: schema.logEntries.createdAt, action: schema.logEntries.action, detail: schema.logEntries.detail })
      .from(schema.logEntries).where(eq(schema.logEntries.leadId, lead.id)).orderBy(asc(schema.logEntries.createdAt)),
    db.select().from(schema.blocklist).where(eq(schema.blocklist.profileUrl, lead.profileUrl)),
  ]);
  const body = {
    erstellt: new Date().toISOString(),
    hinweis: "Auskunft nach Art. 15 DSGVO: alle im LinkedIn-Tool gespeicherten Daten zu dieser Person.",
    person: lead,
    nachrichten: history.map((m) => ({ richtung: m.direction, art: m.kind, text: m.body, zeitpunkt: m.sentAt })),
    protokoll: log,
    sperrliste: blocked.filter((b) => b.accountId === lead.accountId).map((b) => ({ grund: b.reason, seit: b.createdAt })),
  };
  const name = `auskunft-${(lead.publicId ?? String(lead.id)).replace(/[^a-z0-9-]/gi, "_")}.json`;
  return new Response(JSON.stringify(body, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
