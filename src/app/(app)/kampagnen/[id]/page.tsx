import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ownAccount, ownCampaign } from "@/lib/access";
import { deleteCampaign } from "../../actions";
import { ConfirmButton } from "@/components/confirm-button";
import { CampaignForm } from "./form";

export default async function CampaignPage({ params }: PageProps<"/kampagnen/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = await ownCampaign(user.id, Number(id)).catch(() => null);
  if (!campaign) notFound();
  const account = await ownAccount(user.id, campaign.accountId);
  return (
    <div className="max-w-4xl">
      <Link href="/kampagnen" className="text-sm underline">← Kampagnen</Link>
      <h1 className="h1 mt-2">{campaign.name}</h1>
      <CampaignForm campaign={campaign} senderName={account.senderName} />
      <form action={deleteCampaign.bind(null, campaign.id)} className="mt-8 border-t border-slate-200 pt-4">
        <ConfirmButton className="btn-danger" message="Kampagne wirklich löschen? Die Leads bleiben erhalten.">Kampagne löschen</ConfirmButton>
      </form>
    </div>
  );
}
