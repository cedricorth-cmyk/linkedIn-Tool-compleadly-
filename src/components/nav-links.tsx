"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Übersicht" },
  { href: "/kampagnen", label: "Kampagnen" },
  { href: "/leads", label: "Leads" },
  { href: "/antworten", label: "Antworten" },
  { href: "/laeufe", label: "Läufe" },
  { href: "/protokoll", label: "Protokoll" },
  { href: "/sperrliste", label: "Sperrliste" },
  { href: "/einstellungen", label: "Einstellungen" },
];

export function NavLinks({ openReplies, isAdmin }: { openReplies: number; isAdmin: boolean }) {
  const path = usePathname();
  const links = isAdmin ? [...LINKS, { href: "/verwaltung", label: "Verwaltung" }] : LINKS;
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col">
      {links.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`whitespace-nowrap rounded-md px-3 py-2 text-sm ${active ? "bg-white/15 font-medium" : "hover:bg-white/10"}`}
          >
            {l.label}
            {l.href === "/antworten" && openReplies > 0 && (
              <span className="ml-2 rounded-full bg-amber-400 px-1.5 text-xs font-semibold text-slate-900">{openReplies}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
