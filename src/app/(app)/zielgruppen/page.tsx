import Link from "next/link";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { ChevronRight, Target } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { AudienceForm } from "./form";

export default async function AudiencesPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const [audiences, camps] = await Promise.all([
    db.select().from(schema.targetAudiences).where(eq(schema.targetAudiences.accountId, account.id)).orderBy(asc(schema.targetAudiences.name)),
    db.select({ audienceId: schema.campaigns.audienceId, name: schema.campaigns.name }).from(schema.campaigns).where(eq(schema.campaigns.accountId, account.id)),
  ]);
  // Gefunden und noch offen je Zielgruppe (über die Kampagnen, die sie nutzen)
  const { leads, campaigns } = schema;
  const counts = await db.select({
    audienceId: campaigns.audienceId, n: count(),
    open: sql<number>`count(*) filter (where ${leads.status} = 'neu' and ${leads.skipReason} is null)::int`,
  }).from(leads).innerJoin(campaigns, eq(leads.campaignId, campaigns.id))
    .where(and(eq(leads.accountId, account.id), sql`${campaigns.audienceId} is not null`)).groupBy(campaigns.audienceId);
  const stat = new Map(counts.map((c) => [c.audienceId, c]));
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="h1">Zielgruppen</h1>
        <p className="text-sm text-slate-500">
          Eine Zielgruppe ist eine benannte Liste von LinkedIn-Suchen (z. B. „Geschäftsführer Maschinenbau, 2. Grad“). Eine Kampagne nutzt genau eine Zielgruppe und besucht daraus Personen.
          Die Zielgruppe wählst du oben auf der Seite der Kampagne. Tippe auf eine Zielgruppe, um Suchlinks, Treffer und Stand zu sehen.
        </p>
      </div>
      <section className="card overflow-hidden p-0">
        {audiences.length === 0 && <p className="p-4 text-sm text-slate-500">Noch keine Zielgruppe angelegt.</p>}
        <ul>
          {audiences.map((a) => {
            const used = camps.filter((c) => c.audienceId === a.id).map((c) => c.name);
            return (
              <li key={a.id} className="border-b border-slate-100 last:border-b-0">
                <Link href={`/zielgruppen/${a.id}`} className="flex items-center gap-3 px-4 py-3 !text-slate-800 hover:bg-slate-50">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand"><Target size={17} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{a.name}</span>
                    <span className="block truncate text-xs text-slate-500">{a.searchUrls.length} Suchlink{a.searchUrls.length === 1 ? "" : "s"}{stat.get(a.id) ? ` · ${stat.get(a.id)!.n} gefunden, ${stat.get(a.id)!.open} offen` : ""}{used.length ? ` · genutzt in ${used.join(", ")}` : " · in keiner Kampagne"}</span>
                  </span>
                  <ChevronRight size={18} className="text-slate-400" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <h2 className="pt-2 font-semibold">Neue Zielgruppe</h2>
      <AudienceForm accountId={account.id} salesNavOk={account.linkedinPlan === "sales_navigator"} />
    </div>
  );
}
