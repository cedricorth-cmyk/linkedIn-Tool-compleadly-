/** Interne LinkedIn-IDs (ACo…, ACw…, AE…) sind groß/klein-sensibel und bleiben unverändert. */
const INTERNAL_ID = /^A[CE][A-Za-z0-9_-]{10,}$/;

/** Holt den öffentlichen Profilnamen aus einer LinkedIn-URL: linkedin.com/in/<name> */
export function publicIdFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/linkedin\.com\/in\/([^/?#]+)/i);
  if (!m) return null;
  let id = m[1];
  try {
    id = decodeURIComponent(id);
  } catch {
    /* unverändert lassen */
  }
  return INTERNAL_ID.test(id) ? id : id.toLowerCase();
}

export function profileUrlFor(publicIdOrProviderId: string): string {
  return `https://www.linkedin.com/in/${publicIdOrProviderId}`;
}

export function normalizeProfileUrl(url: string): string {
  const id = publicIdFromUrl(url);
  return id ? profileUrlFor(id) : url.trim().replace(/\/+$/, "");
}

export function splitName(full: string): { firstName: string; lastName: string } {
  const parts = full.trim().split(/\s+/);
  if (parts.length <= 1) return { firstName: parts[0] ?? "", lastName: "" };
  return { firstName: parts.slice(0, -1).join(" "), lastName: parts[parts.length - 1] };
}

/**
 * Namens-Schlüssel für die Sperrliste, wenn kein Profil-Link bekannt ist (z. B. aus CompLeadly).
 * Erster Vorname + letzter Namensteil, ohne Titel, Zusätze und Emojis. Abgekürzte Nachnamen ergeben null.
 */
export function nameKey(full: string | null | undefined): string | null {
  if (!full) return null;
  let s = full.normalize("NFC").replace(/\s*[•·]\s*\d\.?\s*$/, "");
  s = s.split(/,| [-|–] /)[0];
  s = s.replace(/\b(dr|prof|dipl|ing|mag|med|rer|nat|phil)\.(-?[a-z]+\.)?/gi, " ");
  s = s.toLowerCase().replace(/[^\p{L}\s.-]/gu, " ").replace(/\s+/g, " ").trim();
  const parts = s.split(" ").filter(Boolean);
  if (parts.length < 2) return null;
  const first = parts[0].replace(/\.$/, "");
  const last = parts[parts.length - 1];
  if (first.length < 2 || last.length < 2 || last.endsWith(".")) return null;
  return `name:${first} ${last}`;
}
