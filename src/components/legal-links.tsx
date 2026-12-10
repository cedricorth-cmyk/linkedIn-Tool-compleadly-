import Link from "next/link";

export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <p className={`flex gap-3 text-xs ${className}`}>
      <Link href="/impressum" className="underline">Impressum</Link>
      <Link href="/datenschutz" className="underline">Datenschutz</Link>
    </p>
  );
}
