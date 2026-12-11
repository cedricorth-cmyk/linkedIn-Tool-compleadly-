"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { Ban, Bot, LayoutDashboard, MessageSquare, Target, Users, Workflow, ChevronDown, CreditCard, KeyRound, LifeBuoy, LogOut, PlayCircle, ScrollText, Settings, Shield, UserRound } from "lucide-react";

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

  // Am Handy gibt es keine Leiste: dort stehen auch die Hauptseiten hier (am Computer links in der Seitenleiste)
  const main = [
    { href: "/", label: "Übersicht", Icon: LayoutDashboard },
    { href: "/kampagnen", label: "Kampagnen", Icon: Workflow },
    { href: "/zielgruppen", label: "Zielgruppen", Icon: Target },
    { href: "/leads", label: "Leads", Icon: Users },
    { href: "/antworten", label: "Antworten", Icon: MessageSquare },
  ];
  const groups = [
    [
      { href: "/laeufe", label: "Läufe", Icon: PlayCircle },
      { href: "/protokoll", label: "Protokoll", Icon: ScrollText },
      { href: "/sperrliste", label: "Sperrliste", Icon: Ban },
    ],
    [
      { href: "/einstellungen", label: "Einstellungen", Icon: Settings },
      { href: "/einstellungen#claude", label: "Claude-Zugang", Icon: Bot },
      ...(isAdmin ? [{ href: "/verwaltung", label: "Verwaltung", Icon: Shield }] : []),
    ],
    [
      { href: "/einstellungen#profil", label: "Profil und Passwort ändern", Icon: UserRound },
      { href: "/passwort-vergessen", label: "Passwort zurücksetzen", Icon: KeyRound },
      { href: "/abrechnung", label: "Abrechnung", Icon: CreditCard },
      { href: "/impressum", label: "Impressum und Datenschutz", Icon: LifeBuoy },
    ],
  ];

  return (
    <details ref={ref} className="relative [&_summary::-webkit-details-marker]:hidden">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-slate-200 py-1 pl-1 pr-2 hover:bg-slate-50" aria-label="Profilmenü">
        <span className="grid size-8 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">{initials}</span>
        <span className="hidden text-sm font-semibold sm:inline">{name}</span>
        <ChevronDown size={14} className="text-slate-500" aria-hidden />
      </summary>
      <div className="absolute right-0 z-40 mt-2 max-h-[80vh] w-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-semibold">{name}</p>
          <p className="truncate text-xs text-slate-500">{email}</p>
        </div>
        <nav className="border-b border-slate-100 py-1 md:hidden">
          {main.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className={`flex items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50 ${(href === "/" ? path === "/" : path.startsWith(href)) ? "font-semibold !text-brand" : "!text-slate-700"}`}>
              <Icon size={16} className="text-slate-500" aria-hidden /> {label}
            </Link>
          ))}
        </nav>
        {groups.map((items, i) => (
          <nav key={i} className="border-b border-slate-100 py-1">
            {items.map(({ href, label, Icon }) => (
              <Link key={href} href={href} className="flex items-center gap-3 px-4 py-2 text-sm !text-slate-700 hover:bg-slate-50">
                <Icon size={16} className="text-slate-500" aria-hidden /> {label}
              </Link>
            ))}
          </nav>
        ))}
        <form action={logout}>
          <button className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-700 hover:bg-red-50">
            <LogOut size={16} aria-hidden /> Abmelden
          </button>
        </form>
      </div>
    </details>
  );
}
