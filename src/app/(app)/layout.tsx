import { and, eq, isNull } from "drizzle-orm";
import { count } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { NavLinks } from "@/components/nav-links";
import { isLive } from "@/engine/providers";
import { logout, switchAccount } from "./actions";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const { account, accounts } = await activeAccount(user.id);

  let openReplies = 0;
  if (account) {
    const [row] = await db.select({ n: count() }).from(schema.leads).where(and(
      eq(schema.leads.accountId, account.id),
      eq(schema.leads.status, "geantwortet"),
      isNull(schema.leads.replyHandledAt),
    ));
    openReplies = row.n;
  }

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex flex-col gap-4 bg-[#0f3d5c] p-3 text-white md:w-56 md:p-4">
        <div className="flex items-center justify-between md:block">
          <p className="font-semibold">OrthX Outreach</p>
          <p className="text-xs text-white/70 md:mt-1">{user.name}</p>
        </div>
        {accounts.length > 1 && account && (
          <form action={switchAccount}>
            <select name="accountId" defaultValue={account.id} className="input text-slate-900">
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            <button className="mt-1 text-xs underline">Konto wechseln</button>
          </form>
        )}
        <NavLinks openReplies={openReplies} isAdmin={user.isAdmin} />
        <form action={logout} className="md:mt-auto">
          <button className="text-xs text-white/70 underline hover:text-white">Abmelden</button>
        </form>
      </aside>
      <main className="flex-1 p-4 md:p-8">
        {account && !isLive(account) && (
          <p className="mb-4 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
            Simulation: Alle Abläufe laufen gegen ein erfundenes LinkedIn. Nichts wird an echte Personen gesendet.
          </p>
        )}
        {account ? children : <p>Für dieses Login ist noch kein LinkedIn-Konto angelegt. Bitte beim Verwalter melden.</p>}
      </main>
    </div>
  );
}
