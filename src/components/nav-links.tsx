"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, MessageSquare, Target, Users, Workflow } from "lucide-react";

const LINKS = [
  { href: "/", label: "Übersicht", icon: LayoutDashboard },
  { href: "/kampagnen", label: "Kampagnen", icon: Workflow },
  { href: "/zielgruppen", label: "Zielgruppen", icon: Target },
  { href: "/leads", label: "Leads", icon: Users },
  { href: "/antworten", label: "Antworten", icon: MessageSquare },
];
// Läufe, Protokoll, Sperrliste, Einstellungen und Verwaltung stehen im Profilmenü (Namenskürzel oben rechts)

export function NavLinks({ openReplies }: { openReplies: number }) {
  const path = usePathname();
  const links = LINKS;
  return (
    <nav className="flex flex-col gap-1">
      {links.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        const Icon = l.icon;
        return (
          <div key={l.href} className="contents">
            <Link
              href={l.href}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-[15px] ${active ? "bg-navy-2 font-semibold ring-1 ring-white/20" : "text-white/90 hover:bg-white/10"}`}
            >
              <Icon size={18} strokeWidth={2} aria-hidden className="shrink-0" />
              {l.label}
              {l.href === "/antworten" && openReplies > 0 && (
                <span className="ml-auto rounded-full bg-brand px-2 text-xs font-bold text-white">{openReplies}</span>
              )}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

/** Handy: die fünf Hauptseiten als Reiter unter der Kopfzeile (wischbar, falls zu schmal) */
export function NavTabs({ openReplies }: { openReplies: number }) {
  const path = usePathname();
  return (
    <nav className="sticky top-[57px] z-20 flex overflow-x-auto border-b border-slate-200 bg-white md:hidden" aria-label="Hauptseiten">
      {LINKS.map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`relative flex flex-1 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-2 px-1.5 py-2.5 text-[13px] ${active ? "border-brand font-semibold !text-brand" : "border-transparent !text-slate-600"}`}
          >
            {l.label}
            {l.href === "/antworten" && openReplies > 0 && (
              <span className="rounded-full bg-orange-500 px-1.5 text-[10px] font-bold text-white">{openReplies}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
