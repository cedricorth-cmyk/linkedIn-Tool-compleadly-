import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { LoginForm } from "./form";
import Link from "next/link";
import { LegalLinks } from "@/components/legal-links";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <h1 className="h1">OrthX Outreach</h1>
        <LoginForm />
        <div className="mt-4 flex items-center justify-between">
          <Link href="/passwort-vergessen" className="text-sm underline">Passwort vergessen?</Link>
          <LegalLinks />
        </div>
      </div>
    </main>
  );
}
