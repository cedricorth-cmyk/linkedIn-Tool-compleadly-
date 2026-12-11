import { requireUser } from "@/lib/auth";

export default async function BillingPage() {
  await requireUser();
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="h1">Abrechnung</h1>
      <section className="card space-y-2">
        <p className="text-sm text-slate-600">Noch nicht eingerichtet. Geplant, sobald weitere Konten oder Kunden dazukommen:</p>
        <ul className="list-disc pl-5 text-sm text-slate-600">
          <li>Tarif und Anzahl der LinkedIn-Konten</li>
          <li>Rechnungen zum Herunterladen</li>
          <li>Zahlungsart</li>
        </ul>
      </section>
    </div>
  );
}
