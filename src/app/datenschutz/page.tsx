export const dynamic = "force-dynamic";

import Link from "next/link";
import { legalText } from "@/lib/legal";

export const metadata = { title: "Datenschutz" };

export default async function Page() {
  const text = await legalText("datenschutz");
  return (
    <main className="mx-auto max-w-2xl p-6">
      <Link href="/" className="text-sm underline">← Zurück</Link>
      <h1 className="h1 mt-4">Datenschutz</h1>
      <div className="whitespace-pre-wrap text-sm leading-relaxed">{text}</div>
    </main>
  );
}
