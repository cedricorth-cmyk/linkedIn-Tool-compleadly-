import { notFound } from "next/navigation";
import { autoLimit } from "@/lib/auto-limits";
import { DEFAULT_WITHDRAW_PER_DAY, todaysLimits } from "@/engine/limits";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { ownAccount, ownCampaign } from "@/lib/access";
import { campaignFunction } from "@/lib/campaign-functions";
import { FunctionForm } from "../form";
import { Play } from "lucide-react";
import { startFunctionNow } from "../../../actions";
import { isSourceFn } from "@/lib/lead-source";

export default async function CampaignFunctionPage({ params }: PageProps<"/kampagnen/[id]/[fn]">) {
  const user = await requireUser();
  const { id, fn } = await params;
  const campaign = await ownCampaign(user.id, Number(id)).catch(() => null);
  const f = campaignFunction(fn);
  if (!campaign || !f) notFound();
  const account = await ownAccount(user.id, campaign.accountId);
  const audiences = fn === "besuchen" || isSourceFn(fn)
    ? (await db.select().from(schema.targetAudiences).where(eq(schema.targetAudiences.accountId, account.id)).orderBy(asc(schema.targetAudiences.name)))
      .map((a) => ({ id: a.id, name: a.name, links: a.searchUrls.length }))
    : [];
  return (
    <div className="max-w-4xl space-y-4">
      <nav className="text-sm text-slate-500">
        <Link href="/kampagnen" className="font-semibold text-brand">Kampagnen</Link> › <Link href={`/kampagnen/${campaign.id}`} className="font-semibold text-brand">{campaign.name}</Link> › {f.name}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-xl bg-brand-soft text-brand"><f.Icon size={20} /></span>
          <h1 className="h1 mb-0">{f.name}</h1>
        </div>
        {f.max && !account.paused && (
          <form action={startFunctionNow.bind(null, campaign.id, f.key)}>
            <button className="btn-go"><Play size={16} /> Diese Funktion jetzt starten</button>
          </form>
        )}
      </div>
      {f.max && <p className="text-xs text-slate-500">Startet nur diese Funktion, mit den Tageslimits und Pausen wie im normalen Lauf. Zuerst speichern, falls du etwas geändert hast.</p>}
      <FunctionForm campaign={campaign} senderName={account.senderName} fn={fn} audiences={audiences}
        autoToday={autoLimit(fn, { ...campaign.settings, auto: { ...campaign.settings.auto, [fn]: true } }, todaysLimits(account.limits, account.rampStartedAt, new Date()), account.limits.withdrawPerDay ?? DEFAULT_WITHDRAW_PER_DAY)} />
    </div>
  );
}
