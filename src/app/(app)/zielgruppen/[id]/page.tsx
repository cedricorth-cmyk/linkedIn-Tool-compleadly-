import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { ExternalLink } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { ownAccount } from "@/lib/access";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteAudience } from "../../actions";
import { AudienceForm } from "../form";
import { AudienceStats } from "./stats";

export default async function AudiencePage({ params }: PageProps<"/zielgruppen/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const [a] = await db.select().from(schema.targetAudiences).where(eq(schema.targetAudiences.id, Number(id)));
  if (!a) notFound();
  const account = await ownAccount(user.id, a.accountId).catch(() => null);
  if (!account) notFound();
  const used = await db.select({ id: schema.campaigns.id, name: schema.campaigns.name, searchIndex: schema.campaigns.searchIndex, searchExhaustedAt: schema.campaigns.searchExhaustedAt }).from(schema.campaigns).where(eq(schema.campaigns.audienceId, a.id));
  return (
    <div className="max-w-4xl space-y-4">
      <nav className="text-sm text-slate-500"><Link href="/zielgruppen" className="font-semibold text-brand">Zielgruppen</Link> › {a.name}</nav>
      <h1 className="h1">{a.name}</h1>
      <p className="text-sm text-slate-500">
        {used.length ? <>Genutzt in: {used.map((c, i) => <span key={c.id}>{i > 0 && ", "}<Link href={`/kampagnen/${c.id}`}>{c.name}</Link></span>)}. Änderungen gelten sofort für diese Kampagnen; geänderte Suchlinks starten dort wieder beim ersten Link.</> : "In keiner Kampagne genutzt."}
      </p>
      <section className="card space-y-2">
        <h2 className="font-semibold">Suchlinks ({a.searchUrls.length})</h2>
        <p className="text-xs text-slate-500">Werden nacheinander abgearbeitet. Mit „Öffnen“ siehst du in LinkedIn selbst, welche Personen die Suche gerade zeigt.</p>
        <ol className="divide-y divide-slate-100 text-sm">
          {a.searchUrls.map((u, i) => {
            const state = used.length === 0 ? null : used.every((c) => c.searchExhaustedAt || c.searchIndex > i) ? "erledigt" : used.some((c) => !c.searchExhaustedAt && c.searchIndex === i) ? "in Arbeit" : "wartet";
            return (
              <li key={i} className="flex items-center gap-3 py-2">
                <span className="w-6 shrink-0 text-slate-400">{i + 1}.</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-slate-600" title={u}>{u.replace(/^https:\/\/(www\.)?linkedin\.com/, "")}</span>
                {state && <span className={`pill ${state === "in Arbeit" ? "bg-brand-soft text-brand" : state === "erledigt" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{state}</span>}
                <a href={u} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 text-sm">Öffnen <ExternalLink size={13} /></a>
              </li>
            );
          })}
        </ol>
      </section>
      <AudienceStats camps={used} links={a.searchUrls.length} />
      <h2 className="pt-2 font-semibold">Suchlinks und Name</h2>
      <AudienceForm accountId={a.accountId} audience={a} salesNavOk={account.linkedinPlan === "sales_navigator"} />
      <form action={deleteAudience.bind(null, a.id)} className="border-t border-slate-200 pt-4">
        <ConfirmButton className="btn-danger" message={`Zielgruppe wirklich löschen?${used.length ? " Die Kampagnen, die sie nutzen, finden dann keine neuen Personen mehr." : ""}`}>Zielgruppe löschen</ConfirmButton>
      </form>
    </div>
  );
}
