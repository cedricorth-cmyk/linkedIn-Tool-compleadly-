/**
 * Unipile verarbeitet „OR“ im LinkedIn-Suchfeld titleFreeText nicht (0 Treffer).
 * Darum wird ein Such-Link mit „A OR B OR C“ im Titel in einzelne Links je Titel aufgeteilt.
 */
export function expandSearchUrl(url: string): string[] {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return [url];
  }
  const raw = u.searchParams.get("titleFreeText");
  if (!raw || !/\sOR\s/i.test(raw)) return [url];
  const quoted = /^".*"$/.test(raw.trim());
  const inner = quoted ? raw.trim().slice(1, -1) : raw;
  const titles = inner.split(/\s+OR\s+/i).map((t) => t.trim().replace(/^"|"$/g, "")).filter(Boolean);
  if (titles.length < 2) return [url];
  return titles.map((t) => {
    const copy = new URL(u.toString());
    copy.searchParams.set("titleFreeText", quoted ? `"${t}"` : t);
    return copy.toString();
  });
}

export function expandSearchUrls(urls: string[]): string[] {
  return [...new Set(urls.flatMap(expandSearchUrl))];
}
