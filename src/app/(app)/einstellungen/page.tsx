import Link from "next/link";
import { Ban, PlayCircle, ScrollText, Shield } from "lucide-react";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { isLive } from "@/engine/providers";
import { unipileConfigured } from "@/engine/unipile";
import { revokeClaudeToken, simulateWarning } from "../actions";
import { listMcpTokens } from "@/mcp/tokens";
import { fmtDateTime } from "@/lib/format";
import { AccountForm, ClaudeTokenForm, ImportForm, LiveForm, PasswordForm, PlanForm, TestMailForm, WeeklyForm } from "./forms";
import { weeklyPrefs } from "@/engine/weekly";
import { mailConfigured, mailInfo } from "@/engine/notify";
import { todaysLimits } from "@/engine/limits";
import { usedSince } from "@/engine/log";

const STATUS: Record<string, string> = {
  test: "Nicht verbunden (Simulation)",
  verbunden: "Verbunden",
  getrennt: "Verbindung getrennt",
  eingeschraenkt: "Von LinkedIn eingeschränkt",
};

const { campaigns, mcpCalls } = schema;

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
  const [tokens, calls] = await Promise.all([
    listMcpTokens(user.id),
    db.select().from(mcpCalls).where(eq(mcpCalls.userId, user.id)).orderBy(desc(mcpCalls.id)).limit(10),
  ]);
  const weekly = await weeklyPrefs(user.id);
  const mail = mailInfo();
  const mcpUrl = `${(process.env.APP_URL ?? "").replace(/\/$/, "")}/mcp`;

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className="h1">Einstellungen · {account.name}</h1>
      <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { href: "/laeufe", label: "Läufe", Icon: PlayCircle },
          { href: "/protokoll", label: "Protokoll", Icon: ScrollText },
          { href: "/sperrliste", label: "Sperrliste", Icon: Ban },
          ...(user.isAdmin ? [{ href: "/verwaltung", label: "Verwaltung", Icon: Shield }] : []),
        ].map(({ href, label, Icon }) => (
          <Link key={href} href={href} className="card flex items-center gap-2 p-3 text-sm font-semibold !text-slate-800 hover:bg-slate-50">
            <Icon size={17} className="text-brand" aria-hidden /> {label}
          </Link>
        ))}
      </nav>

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


      <section id="mail" className="card scroll-mt-20 space-y-3">
        <h2 className="font-semibold">E-Mail-Versand</h2>
        {mail.configured ? (
          <>
            <p className="text-sm text-slate-600">
              Eingerichtet: Absender <b>{mail.from}</b> über {mail.host}:{mail.port}{mail.user ? " mit Anmeldung" : ""}.
              Darüber kommen Pause-Meldungen, der Wochenbericht und „Passwort vergessen“.
            </p>
            <TestMailForm />
          </>
        ) : (
          <p className="text-sm text-slate-600">
            Noch nicht eingerichtet. Bis dahin stehen Pause-Meldungen und Wochenbericht nur im Protokoll, und „Passwort vergessen“ geht nicht.
            Die Zugangsdaten (z. B. von Brevo) werden auf dem Server eingetragen, nicht hier. Anleitung: MAILVERSAND.md im Repository.
          </p>
        )}
      </section>

      <section id="wochenbericht" className="card scroll-mt-20 space-y-3">
        <h2 className="font-semibold">Wochenbericht</h2>
        <p className="text-sm text-slate-600">
          Einmal pro Woche: ob alles sauber durchgelaufen ist, was jedes Konto in den letzten 7 Tagen gemacht hat (mit Vergleich zur Vorwoche), Warnungen und Fehler.
          {mailConfigured() ? " Kommt per Mail an deine Adresse und steht im Protokoll." : " Mailversand ist auf dem Server noch nicht eingerichtet: Der Bericht steht bis dahin nur im Protokoll."}
        </p>
        <WeeklyForm prefs={weekly} />
        <Link href="/einstellungen/wochenbericht" className="text-sm">Bericht für die letzten 7 Tage jetzt ansehen</Link>
      </section>

      <section id="claude" className="card scroll-mt-20 space-y-3">
        <h2 className="font-semibold">Claude-Zugang</h2>
        <p className="text-sm text-slate-600">
          Mit einem Schlüssel kann Claude deine Konten, Kampagnen, Leads, Antworten und Zahlen lesen. Mit „Lesen und bremsen“ kann Claude
          zusätzlich pausieren, Kampagnen stoppen und Probeläufe starten. Senden, Fortsetzen und Limits erhöhen geht nur hier in der App.
          Claude sieht nur deine eigenen Konten. Nach einem Passwortwechsel sind alle Schlüssel ungültig.
        </p>
        <ClaudeTokenForm mcpUrl={mcpUrl} />
        {tokens.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th>Name</th><th>Rechte</th><th>Gültig bis</th><th>Zuletzt genutzt</th><th /></tr></thead>
            <tbody>
              {tokens.map((t) => {
                const active = !t.revokedAt && t.expiresAt > now;
                return (
                  <tr key={t.id} className={active ? "" : "text-slate-400"}>
                    <td>{t.name} <span className="font-mono text-xs">{t.prefix}…</span></td>
                    <td>{t.scope === "bremsen" ? "Lesen und bremsen" : "Nur lesen"}</td>
                    <td>{t.revokedAt ? "widerrufen" : fmtDateTime(t.expiresAt)}</td>
                    <td>{fmtDateTime(t.lastUsedAt)}</td>
                    <td className="text-right">
                      {active && (
                        <form action={revokeClaudeToken.bind(null, t.id)}><button className="btn-secondary">Widerrufen</button></form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {calls.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-slate-600">Letzte Aufrufe über Claude</summary>
            <ul className="mt-2 space-y-1">
              {calls.map((c) => (
                <li key={c.id}>{fmtDateTime(c.createdAt)} · {c.tool} · {c.ok ? "ok" : `Fehler: ${c.error}`}</li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <section id="profil" className="card scroll-mt-20 space-y-2">
        <h2 className="font-semibold">Eigenes Passwort</h2>
        <PasswordForm />
      </section>
    </div>
  );
}
