export const RUN_STATUS: Record<string, [string, string]> = {
  geplant: ["Geplant", "bg-slate-100 text-slate-700"],
  laeuft: ["Läuft", "bg-sky-100 text-sky-800"],
  fertig: ["Fertig", "bg-emerald-100 text-emerald-800"],
  abgebrochen: ["Abgebrochen", "bg-red-100 text-red-800"],
  uebersprungen: ["Übersprungen", "bg-amber-100 text-amber-800"],
  probelauf: ["Probelauf", "bg-violet-100 text-violet-800"],
};

export const SUMMARY_LABEL: Record<string, string> = {
  profilbesucherEingeladen: "Profilbesucher eingeladen", besucht: "Besucht", gefolgt: "Gefolgt", eingeladen: "Eingeladen",
  zurueckgezogen: "Zurückgezogen", nachricht1: "Nachricht 1", nachricht2: "Nachricht 2", uebersprungen: "Übersprungen",
  neueVernetzungen: "Neue Vernetzungen", geliked: "Beiträge geliked", firmenGefolgt: "Unternehmensseiten gefolgt", inmails: "InMails",
};
