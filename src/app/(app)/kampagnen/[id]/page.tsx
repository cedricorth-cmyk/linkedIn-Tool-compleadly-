import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { ownAccount, ownCampaign } from "@/lib/access";
import { deleteCampaign } from "../../actions";
import { ConfirmButton } from "@/components/confirm-button";
import { CampaignForm, LeadImportForm } from "./form";

export default async function CampaignPage({ params, searchParams }: PageProps<"/kampagnen/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = await ownCampaign(user.id, Number(id)).catch(() => null);
  if (!campaign) notFound();
  const account = await ownAccount(user.id, campaign.accountId);
  const fehltRaw = (await searchParams).fehlt;
  const fehlt = typeof fehltRaw === "string" ? fehltRaw.slice(0, 40) : null;
  return (
    <div className="max-w-4xl">
      <Link href="/kampagnen" className="text-sm underline">← Kampagnen</Link>
      <h1 className="h1 mt-2">{campaign.name}</h1>
      {fehlt && <p className="mb-4 rounded-md bg-amber-50 p-3 text-sm text-amber-800">Aktivieren geht erst, wenn {fehlt} einen Text hat (oder der Schritt auf 0 steht).</p>}
      {!fehlt && !campaign.active && (!campaign.message1.trim() || !campaign.message2.trim()) && (
        <p className="mb-4 rounded-md bg-slate-50 p-3 text-sm text-slate-600">Bitte unten die Nachrichtentexte für diese Kampagne eintragen.</p>
      )}
      <CampaignForm campaign={campaign} senderName={account.senderName} />
      <section className="card mt-6 space-y-2">
        <h2 className="font-semibold">Leads importieren</h2>
        <p className="text-sm text-slate-600">
          CSV-Datei mit einer Spalte für die LinkedIn-Profiladresse, optional Vorname, Nachname, Firma, Position.
          Die Personen werden wie Treffer aus der Suche behandelt: erst besucht, dann eingeladen. Bekannte und gesperrte Personen werden übersprungen.
        </p>
        <LeadImportForm campaignId={campaign.id} />
      </section>
      <form action={deleteCampaign.bind(null, campaign.id)} className="mt-8 border-t border-slate-200 pt-4">
        <ConfirmButton className="btn-danger" message="Kampagne wirklich löschen? Die Leads bleiben erhalten.">Kampagne löschen</ConfirmButton>
      </form>
    </div>
  );
}
