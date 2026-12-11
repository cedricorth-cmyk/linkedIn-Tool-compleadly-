import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth";
import { activeAccount } from "@/lib/access";
import { fmtDate } from "@/lib/format";
import { removeBlock } from "../actions";
import { BlockForm } from "./form";

export default async function BlocklistPage() {
  const user = await requireUser();
  const { account } = await activeAccount(user.id);
  if (!account) return null;
  const rows = await db.select().from(schema.blocklist)
    .where(eq(schema.blocklist.accountId, account.id)).orderBy(desc(schema.blocklist.createdAt));

  return (
    <div className="max-w-4xl space-y-4">
      <h1 className="h1">Sperrliste</h1>
      <p className="text-sm text-slate-600">Wer hier steht, wird nie wieder angeschrieben, eingeladen oder besucht.</p>
      <BlockForm accountId={account.id} />
      <div className="card overflow-x-auto p-0">
        <table className="table">
          <thead><tr><th>Name</th><th>Profil</th><th>Grund</th><th>Seit</th><th></th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>{b.name ?? "–"}</td>
                <td><a className="underline" href={b.profileUrl} target="_blank" rel="noreferrer">Profil</a></td>
                <td>{b.reason}</td>
                <td>{fmtDate(b.createdAt)}</td>
                <td>
                  <form action={removeBlock.bind(null, b.id)}>
                    <button className="text-xs text-red-700 underline">Entfernen</button>
                  </form>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-slate-500">Leer.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
