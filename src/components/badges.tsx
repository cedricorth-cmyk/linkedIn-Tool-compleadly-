import { STATUS_LABEL } from "@/lib/format";

const STATUS_COLOR: Record<string, string> = {
  neu: "bg-slate-100 text-slate-700",
  besucht: "bg-slate-100 text-slate-700",
  eingeladen: "bg-sky-100 text-sky-800",
  zurueckgezogen: "bg-slate-200 text-slate-600",
  vernetzt: "bg-indigo-100 text-indigo-800",
  nachricht1: "bg-violet-100 text-violet-800",
  nachricht2: "bg-violet-200 text-violet-900",
  geantwortet: "bg-emerald-100 text-emerald-800",
  inmail: "bg-indigo-100 text-indigo-800",
  gesperrt: "bg-red-100 text-red-800",
};

export function StatusBadge({ status }: { status: string }) {
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_COLOR[status] ?? ""}`}>{STATUS_LABEL[status] ?? status}</span>;
}

const LEVEL: Record<string, [string, string]> = {
  info: ["Info", "bg-slate-100 text-slate-700"],
  warnung: ["Warnung", "bg-amber-100 text-amber-800"],
  fehler: ["Fehler", "bg-red-100 text-red-800"],
};

export function LogLevelBadge({ level }: { level: string }) {
  const [label, cls] = LEVEL[level] ?? [level, ""];
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}
