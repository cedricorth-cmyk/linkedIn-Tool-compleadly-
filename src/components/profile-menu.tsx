"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Bot, ChevronDown, CreditCard, KeyRound, LifeBuoy, LogOut, Settings, Shield, UserRound } from "lucide-react";

/** Profilmenü hinter dem Namenskürzel oben rechts */
export function ProfileMenu({ name, email, initials, isAdmin, logout }: {
  name: string; email: string; initials: string; isAdmin: boolean; logout: () => Promise<void>;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  // Beim Seitenwechsel und bei Klick daneben schließen
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [path]);
  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  const items = [
    { href: "/einstellungen#profil", label: "Profil und Passwort ändern", Icon: UserRound },
    { href: "/passwort-vergessen", label: "Passwort zurücksetzen", Icon: KeyRound },
    { href: "/einstellungen", label: "Konto-Einstellungen", Icon: Settings },
    { href: "/einstellungen#claude", label: "Claude-Zugang", Icon: Bot },
    { href: "/abrechnung", label: "Abrechnung", Icon: CreditCard },
    ...(isAdmin ? [{ href: "/verwaltung", label: "Verwaltung", Icon: Shield }] : []),
  ];

  return (
    <details ref={ref} className="relative [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-slate-200 py-1 pl-1 pr-2 hover:bg-slate-50" aria-label="Profilmenü">
        <span className="grid size-8 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{initials}</span>
        <span className="hidden text-sm font-semibold sm:inline">{name}</span>
        <ChevronDown size={14} className="text-slate-500" aria-hidden />
      </summary>
      <div className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-semibold">{name}</p>
          <p className="truncate text-xs text-slate-500">{email}</p>
        </div>
        <nav className="py-1">
          {items.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="flex items-center gap-3 px-4 py-2 text-sm !text-slate-700 hover:bg-slate-50">
              <Icon size={16} className="text-slate-500" aria-hidden /> {label}
            </Link>
          ))}
          <Link href="/impressum" className="flex items-center gap-3 px-4 py-2 text-sm !text-slate-700 hover:bg-slate-50">
            <LifeBuoy size={16} className="text-slate-500" aria-hidden /> Impressum und Datenschutz
          </Link>
        </nav>
        <form action={logout} className="border-t border-slate-100">
          <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-700 hover:bg-red-50">
            <LogOut size={16} aria-hidden /> Abmelden
          </button>
        </form>
      </div>
    </details>
  );
}
