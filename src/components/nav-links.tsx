"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Ban, LayoutDashboard, MessageSquare, PlayCircle, ScrollText, Settings, Shield, Users, Workflow } from "lucide-react";

const LINKS = [
  { href: "/", label: "Übersicht", icon: LayoutDashboard },
  { href: "/kampagnen", label: "Kampagnen", icon: Workflow },
  { href: "/leads", label: "Leads", icon: Users },
  { href: "/antworten", label: "Antworten", icon: MessageSquare },
  { href: "/laeufe", label: "Läufe", icon: PlayCircle },
  { href: "/protokoll", label: "Protokoll", icon: ScrollText },
  { href: "/sperrliste", label: "Sperrliste", icon: Ban },
  { href: "/einstellungen", label: "Einstellungen", icon: Settings },
];

export function NavLinks({ openReplies, isAdmin }: { openReplies: number; isAdmin: boolean }) {
  const path = usePathname();
  const links = isAdmin ? [...LINKS, { href: "/verwaltung", label: "Verwaltung", icon: Shield }] : LINKS;
  return (
    <nav className="flex gap-1 overflow-x-auto md:flex-col">
      {links.map((l, i) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        const Icon = l.icon;
        return (
          <div key={l.href} className="contents">
            {i === 7 && <hr className="my-2 hidden border-white/15 md:block" />}
            <Link
              href={l.href}
              className={`flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-[15px] ${active ? "bg-navy-2 font-semibold ring-1 ring-white/20" : "text-white/90 hover:bg-white/10"}`}
            >
              <Icon size={18} strokeWidth={2} aria-hidden />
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
