import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { isLive } from "@/engine/providers";
import { unipileConfigured } from "@/engine/unipile";
import { simulateWarning } from "../actions";
import { AccountForm, ImportForm, LiveForm, PasswordForm, PlanForm } from "./forms";
import { todaysLimits } from "@/engine/limits";
import { usedSince } from "@/engine/log";

const STATUS: Record<string, string> = {
  test: "Nicht verbunden (Simulation)",
  verbunden: "Verbunden",
  getrennt: "Verbindung getrennt",
  eingeschraenkt: "Von LinkedIn eingeschränkt",
};

const { campaigns } = schema;

export default async function SettingsPage({ searchParams }: PageProps<"/einstellungen">) {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const sp = await searchParams;
  const unipile = unipileConfigured();
  const campaignList = await db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns).where(eq(campaigns.accountId, account.id));
  const serverLive = process.env.LINKEDIN_MODE === "live";
  const now = new Date();
  const today = {
    ...todaysLimits(account.limits, account.rampStartedAt, now),
    invitesLast7Days: (await usedSince(account.id, new Date(now.getTime() - 7 * 86400_000))).invites,
  };

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="h1">Einstellungen · {account.name}</h1>

      <section className="card space-y-2">
        <h2 className="font-semibold">LinkedIn-Verbindung</h2>
        <p>
          <span className="font-medium">{STATUS[account.status]}</span>
          {account.lastStatusMessage && <span className="text-sm text-slate-500"> (letzte Meldung: {account.lastStatusMessage})</span>}
        </p>
        {sp.unipile === "verbunden" && <p className="text-sm text-emerald-700">Anmeldung bei LinkedIn abgeschlossen. Die Bestätigung kommt in wenigen Sekunden.</p>}
        {sp.unipile === "fehler" && <p className="text-sm text-red-600">Die Verbindung mit LinkedIn hat nicht geklappt. Bitte noch einmal versuchen.</p>}
 {sp.unipile === "doppelt" && <p className="text-sm text-red-600">Dieses LinkedIn-Konto ist schon mit einem anderen Konto im Tool verbunden. Ein LinkedIn-Konto darf nur einmal laufen.</p>}
        {sp.unipile === "nicht-eingerichtet" && <p className="text-sm text-red-600">Der Unipile-Zugang ist auf dem Server noch nicht eingerichtet.</p>}
        <p className="text-sm text-slate-600">
          Die Anmeldung läuft direkt bei Unipile und LinkedIn. Dein LinkedIn-Passwort wird hier nie gespeichert.
        </p>
        {unipile ? (
          <a href="/api/unipile/connect" className="btn-primary">{account.unipileAccountId ? "Neu verbinden" : "LinkedIn verbinden"}</a>
        ) : (
          <p className="text-sm text-slate-500">Unipile ist auf dem Server noch nicht eingerichtet (Etappe 3).</p>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">Echter Versand</h2>
        <p className="text-sm">
          Status: <strong>{isLive(account) ? "aktiv, es wird an echte Personen gesendet" : "aus, nur Simulation"}</strong>
        </p>
        <ul className="list-disc pl-5 text-sm text-slate-600">
          <li>Server erlaubt echten Versand: {serverLive ? "ja" : "nein"}</li>
          <li>LinkedIn verbunden: {account.unipileAccountId ? "ja" : "nein"}</li>
          <li>Für dieses Konto freigegeben: {account.liveEnabled ? "ja" : "nein"}</li>
        </ul>
        {account.unipileAccountId ? <LiveForm account={account} /> : <p className="text-sm text-slate-500">Freigabe ist möglich, sobald LinkedIn verbunden ist.</p>}
      </section>

      <PlanForm account={account} />

      <AccountForm account={account} today={today} />

      <section className="card space-y-2">
        <h2 className="font-semibold">CompLeadly-Daten übernehmen</h2>
        <p className="text-sm text-slate-600">
          CSV- oder JSON-Export mit LinkedIn-Profiladresse. Übernommen werden Name, Firma, Status, Vernetzungsdatum und, falls vorhanden, der Nachrichtenverlauf.
          Standard: Alle Personen kommen auf die Sperrliste und werden nie erneut angeschrieben. Mehrfach importieren ist unschädlich.
        </p>
        <ImportForm accountId={account.id} campaigns={campaignList} />
      </section>

      {account.status === "test" && (
        <section className="card space-y-2">
          <h2 className="font-semibold">Testwerkzeuge</h2>
          <p className="text-sm text-slate-600">Simuliert eine Einschränkung durch LinkedIn. Das Konto pausiert dann automatisch für 48 bis 72 Stunden.</p>
          <form action={simulateWarning.bind(null, account.id)}>
            <button className="btn-secondary">LinkedIn-Warnung simulieren</button>
          </form>
        </section>
      )}

      <section className="card space-y-2">
        <h2 className="font-semibold">Eigenes Passwort</h2>
        <PasswordForm />
      </section>
    </div>
  );
}
