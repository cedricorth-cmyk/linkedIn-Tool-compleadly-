import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { AccountForm } from "./form";

const STATUS: Record<string, string> = {
  test: "Testmodus (noch nicht mit LinkedIn verbunden)",
  verbunden: "Verbunden",
  getrennt: "Verbindung getrennt",
  eingeschraenkt: "Von LinkedIn eingeschränkt",
};

export default async function SettingsPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="h1">Einstellungen</h1>
      <div className="card space-y-1">
        <p className="label">LinkedIn-Verbindung</p>
        <p className="font-medium">{STATUS[account.status]}</p>
        <p className="text-sm text-slate-600">
          Die Verbindung über Unipile (Anmeldung direkt bei LinkedIn, ohne dass dein Passwort hier gespeichert wird) folgt in Etappe 3.
        </p>
        <button className="btn-secondary mt-2" disabled>LinkedIn verbinden (ab Etappe 3)</button>
      </div>
      <AccountForm account={account} />
      <div className="card space-y-1 text-sm text-slate-600">
        <p className="label">Sicherheitsregeln (fest eingebaut ab Etappe 2)</p>
        <ul className="list-disc pl-5">
          <li>Automatische Pause für 48 bis 72 Stunden und Meldung, sobald LinkedIn warnt, einschränkt oder die Verbindung abbricht</li>
          <li>Bei jeder Antwort stoppt die Automatik für diese Person sofort</li>
          <li>Jede Nachricht geht je Person nur einmal raus</li>
          <li>Personen auf der Sperrliste und bereits in CompLeadly Kontaktierte werden übersprungen</li>
          <li>Wöchentliche Meldung montags um 14:30 Uhr</li>
        </ul>
      </div>
    </div>
  );
}
