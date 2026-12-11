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
