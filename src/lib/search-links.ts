/** Erlaubte Suchlinks: normale LinkedIn-Personensuche oder Sales-Navigator-Personensuche */
export const isPeopleSearchUrl = (u: string) => /linkedin\.com\/search\/results\/people/i.test(u);
export const isSalesNavUrl = (u: string) => /linkedin\.com\/sales\/search\/people/i.test(u);
export const isAllowedSearchUrl = (u: string) => isPeopleSearchUrl(u) || isSalesNavUrl(u);
export const SEARCH_URL_ERROR = "Suchlinks müssen aus der LinkedIn-Personensuche (linkedin.com/search/results/people/…) oder dem Sales Navigator (linkedin.com/sales/search/people…) stammen";

export function splitUrls(raw: string) {
  return [...new Set(raw.split(/\s+/).map((x) => x.trim()).filter(Boolean))];
}
