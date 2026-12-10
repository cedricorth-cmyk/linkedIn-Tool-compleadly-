import { and, eq, isNull } from "drizzle-orm";
import { count } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { NavLinks } from "@/components/nav-links";
import { LegalLinks } from "@/components/legal-links";
import { isLive } from "@/engine/providers";
import { killSwitch, workerHeartbeat } from "@/engine/settings";
import { fmtDateTime } from "@/lib/format";
import Link from "next/link";
import { asc, desc, inArray } from "drizzle-orm";
import { Bell, CirclePause, Clock, Loader, OctagonX } from "lucide-react";
import { logout, switchAccount } from "./actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const { account, accounts } = await activeAccount(user.id);

  const [kill, beat] = await Promise.all([killSwitch(), workerHeartbeat()]);
  const workerStale = isStale(beat);
  let openReplies = 0;
  if (account) {
    const [row] = await db.select({ n: count() }).from(schema.leads).where(and(
      eq(schema.leads.accountId, account.id),
      eq(schema.leads.status, "geantwortet"),
      isNull(schema.leads.replyHandledAt),
    ));
    openReplies = row.n;
  }
  const status = await headerStatus(account?.id ?? null, account?.paused ?? false, !!kill);

  const initials = user.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2.5 md:px-6">
        <Link href="/" className="flex items-center gap-2 md:w-52">
          <LogoMark />
          <span className="text-lg font-bold tracking-tight text-navy">OrthX <span className="text-brand">Outreach</span></span>
        </Link>
        <div className="hidden flex-1 justify-center lg:flex">
          <span className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm ${status.tone}`}>
            <status.Icon size={15} aria-hidden /> {status.text}
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {accounts.length > 1 && account && (
            <form action={switchAccount} className="hidden items-center gap-1 md:flex">
              <select name="accountId" defaultValue={account.id} className="input w-auto py-1.5" aria-label="Konto">
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <button className="btn-secondary py-1.5">Wechseln</button>
            </form>
          )}
          <Link href="/antworten" className="relative rounded-full p-2 text-slate-600 hover:bg-slate-100" aria-label="Offene Antworten">
            <Bell size={20} />
            {openReplies > 0 && <span className="absolute -right-0.5 -top-0.5 rounded-full bg-orange-500 px-1.5 text-[10px] font-bold text-white">{openReplies}</span>}
          </Link>
          <div className="flex items-center gap-2 rounded-full border border-slate-200 py-1 pl-1 pr-3">
            <span className="grid size-8 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{initials}</span>
            <span className="hidden text-sm font-semibold sm:inline">{user.name}</span>
          </div>
        </div>
      </header>
      <div className="flex flex-1 flex-col md:flex-row">
        <aside className="flex flex-col gap-4 bg-navy p-3 text-white md:w-60 md:p-4">
          <NavLinks openReplies={openReplies} isAdmin={user.isAdmin} />
          <div className="hidden space-y-2 px-3 md:mt-auto md:block">
            <form action={logout}>
              <button className="text-sm text-white/80 hover:text-white">Abmelden</button>
            </form>
            <LegalLinks className="text-white/60" />
          </div>
        </aside>
        <main className="min-w-0 flex-1 p-3 md:p-6">
          {kill && (
            <p className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-900">
              Not-Aus aktiv seit {fmtDateTime(new Date(kill.at))} (durch {kill.by}). Alle Konten stehen still.
            </p>
          )}
          {workerStale && (
            <p className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {beat ? `Der Hintergrund-Prozess hat sich seit ${fmtDateTime(beat)} nicht gemeldet.` : "Der Hintergrund-Prozess hat sich noch nicht gemeldet."} Ohne ihn laufen keine Kampagnen.
            </p>
          )}
          {account && !isLive(account) && (
            <p className="mb-4 rounded-xl border border-sky-200 bg-white px-4 py-3 text-sm text-sky-900">
              Simulation: Alle Abläufe laufen gegen ein erfundenes LinkedIn. Nichts wird an echte Personen gesendet.
            </p>
          )}
          {account ? children : <p>Für dieses Login ist noch kein LinkedIn-Konto angelegt. Bitte beim Verwalter melden.</p>}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 md:hidden">
            <form action={logout}><button className="underline">Abmelden</button></form>
            <LegalLinks />
          </div>
        </main>
      </div>
    </div>
  );
}

/** Eigenes Zeichen: verbundene Punkte (Netzwerk) */
function LogoMark() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden>
      <circle cx="16" cy="16" r="15" fill="#1b6aa5" />
      <circle cx="10" cy="12" r="3" fill="#fff" />
      <circle cx="22" cy="10" r="2.5" fill="#fff" />
      <circle cx="19" cy="22" r="3.5" fill="#fff" />
      <path d="M10 12 L22 10 M10 12 L19 22 M22 10 L19 22" stroke="#fff" strokeWidth="1.6" opacity=".8" />
    </svg>
  );
}

/** Hintergrund-Prozess gilt als ausgefallen, wenn er sich länger als 5 Min. nicht gemeldet hat */
function isStale(beat: Date | null) {
  return !beat || new Date().getTime() - beat.getTime() > 5 * 60_000;
}

/** Statuszeile in der Kopfzeile: läuft gerade, nächster Lauf, pausiert */
async function headerStatus(accountId: number | null, paused: boolean, kill: boolean) {
  if (kill) return { text: "Not-Aus aktiv", Icon: OctagonX, tone: "border-red-200 bg-red-50 text-red-800" };
  if (paused) return { text: "Konto pausiert", Icon: CirclePause, tone: "border-amber-200 bg-amber-50 text-amber-800" };
  if (!accountId) return { text: "Kein Konto", Icon: Clock, tone: "border-slate-200 text-slate-500" };
  const [r] = await db.select({ status: schema.runs.status, at: schema.runs.plannedAt, name: schema.campaigns.name })
    .from(schema.runs).innerJoin(schema.campaigns, eq(schema.runs.campaignId, schema.campaigns.id))
    .where(and(eq(schema.runs.accountId, accountId), inArray(schema.runs.status, ["laeuft", "geplant"])))
    .orderBy(desc(schema.runs.status), asc(schema.runs.plannedAt)).limit(1);
  if (!r) return { text: "Kein Lauf geplant – Kampagne aktivieren", Icon: Clock, tone: "border-slate-200 text-slate-500" };
  if (r.status === "laeuft") return { text: `Läuft gerade: ${r.name}`, Icon: Loader, tone: "border-emerald-200 bg-emerald-50 text-emerald-800" };
  return { text: `Nächster Lauf: ${r.name}, ${fmtDateTime(r.at)}`, Icon: Clock, tone: "border-slate-200 text-slate-600" };
}
