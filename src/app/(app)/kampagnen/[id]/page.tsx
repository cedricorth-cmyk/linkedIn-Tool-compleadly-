import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ownCampaign } from "@/lib/access";
import { CampaignForm } from "./form";

export default async function CampaignPage({ params }: PageProps<"/kampagnen/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = await ownCampaign(user.id, Number(id)).catch(() => null);
  if (!campaign) notFound();
  return (
    <div className="max-w-4xl">
      <Link href="/kampagnen" className="text-sm underline">← Kampagnen</Link>
      <h1 className="h1 mt-2">{campaign.name}</h1>
      <CampaignForm campaign={campaign} />
    </div>
  );
}
