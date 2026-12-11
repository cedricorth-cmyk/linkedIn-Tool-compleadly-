import Link from "next/link";
import { asc, eq } from "drizzle-orm";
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
  return (
    <div className="max-w-4xl space-y-4">
      <div>
        <h1 className="h1">Zielgruppen</h1>
        <p className="text-sm text-slate-500">Benannte Suchlinks, die du in den Kampagnen bei „Besuchen und Folgen“ auswählst. Eine Zielgruppe kann in mehreren Kampagnen genutzt werden.</p>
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
                    <span className="block truncate text-xs text-slate-500">{a.searchUrls.length} Suchlink{a.searchUrls.length === 1 ? "" : "s"}{used.length ? ` · genutzt in ${used.join(", ")}` : " · in keiner Kampagne"}</span>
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
