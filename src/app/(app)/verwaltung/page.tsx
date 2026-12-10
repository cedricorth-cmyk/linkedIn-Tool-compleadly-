import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { addAccountToUser, setKillSwitch } from "../actions";
import { killSwitch } from "@/engine/settings";
import { legalText } from "@/lib/legal";
import { LegalForm } from "./legal-form";
import { NewUserForm, ResetPasswordForm } from "./forms";

const STATUS: Record<string, string> = { test: "Simulation", verbunden: "Verbunden", getrennt: "Getrennt", eingeschraenkt: "Eingeschränkt" };

export default async function AdminPage() {
  await requireAdmin();
  const [kill, impressum, datenschutz] = await Promise.all([killSwitch(), legalText("impressum"), legalText("datenschutz")]);
  const [users, accounts] = await Promise.all([
    db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, isAdmin: schema.users.isAdmin })
      .from(schema.users).orderBy(asc(schema.users.id)),
    db.select().from(schema.linkedinAccounts).orderBy(asc(schema.linkedinAccounts.id)),
  ]);

  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="h1">Verwaltung</h1>
      <p className="text-sm text-slate-600">
        Jeder Nutzer sieht nur seine eigenen LinkedIn-Konten, Kampagnen, Leads und Protokolle. Hier legst du neue Nutzer und Konten an.
      </p>
      <section className={`card space-y-2 ${kill ? "border-red-300 bg-red-50" : ""}`}>
        <h2 className="font-semibold">Not-Aus</h2>
        <p className="text-sm text-slate-600">Stoppt sofort alle Konten aller Nutzer. Laufende Läufe brechen vor der nächsten Aktion ab. Antworten werden weiter erfasst.</p>
        <form action={setKillSwitch.bind(null, !kill)}>
          <button className={kill ? "btn-primary" : "btn-danger"}>{kill ? "Not-Aus aufheben" : "Not-Aus: alles stoppen"}</button>
        </form>
      </section>
      <NewUserForm />
      <div className="space-y-3">
        {users.map((u) => (
          <div key={u.id} className="card space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{u.name} {u.isAdmin && <span className="text-xs font-normal text-slate-500">(Verwalter)</span>}</p>
              <p className="text-sm text-slate-500">{u.email}</p>
            </div>
            <ul className="text-sm">
              {accounts.filter((a) => a.userId === u.id).map((a) => (
                <li key={a.id}>
                  {a.name} · {STATUS[a.status]}{a.paused ? " · pausiert" : ""}{a.liveEnabled ? " · echter Versand an" : ""}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-4 border-t border-slate-100 pt-2">
              <form action={addAccountToUser.bind(null, u.id)} className="flex flex-wrap items-center gap-2">
                <input className="input w-48" name="accountName" placeholder="Weiteres LinkedIn-Konto" />
                <input className="input w-40" name="senderName" placeholder="Absendername" />
                <button className="btn-secondary">Hinzufügen</button>
              </form>
              <ResetPasswordForm userId={u.id} />
            </div>
          </div>
        ))}
      </div>
      <details className="card">
        <summary className="cursor-pointer font-semibold">Impressum bearbeiten</summary>
        <div className="mt-3"><LegalForm kind="impressum" text={impressum} /></div>
      </details>
      <details className="card">
        <summary className="cursor-pointer font-semibold">Datenschutzerklärung bearbeiten</summary>
        <p className="mt-2 text-xs text-slate-500">Vorlage, keine Rechtsberatung. Bitte vor dem Start prüfen lassen.</p>
        <div className="mt-3"><LegalForm kind="datenschutz" text={datenschutz} /></div>
      </details>
    </div>
  );
}
