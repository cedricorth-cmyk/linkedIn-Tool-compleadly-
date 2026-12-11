import { ResetForm } from "./form";

export default async function NewPasswordPage({ searchParams }: PageProps<"/passwort-neu">) {
  const token = (await searchParams).token;
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm space-y-3">
        <h1 className="h1">Neues Passwort</h1>
        {typeof token === "string" ? <ResetForm token={token} /> : <p className="text-sm">Der Link ist unvollständig.</p>}
      </div>
    </main>
  );
}
