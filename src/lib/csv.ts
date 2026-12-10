/** Einfacher CSV-Leser (Komma oder Semikolon, Anführungszeichen erlaubt) */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  return rows;
}

export type ImportedPerson = { profileUrl: string; firstName: string; lastName: string; company: string; headline: string };

/** Findet Spalten für Profil-URL und Namen anhand typischer Überschriften (CompLeadly-Export u. a.) */
export function peopleFromCsv(text: string): { people: ImportedPerson[]; skipped: number } {
  const rows = parseCsv(text);
  if (rows.length < 2) return { people: [], skipped: 0 };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const find = (...keys: string[]) => head.findIndex((h) => keys.some((k) => h.includes(k)));
  let urlCol = head.findIndex((h) => /linkedin|profil.*(url|link)|profile.*(url|link)|^url$/.test(h));
  if (urlCol < 0) urlCol = rows[1].findIndex((v) => /linkedin\.com\/in\//i.test(v));
  const firstCol = find("vorname", "first");
  const lastCol = find("nachname", "last", "surname");
  const companyCol = find("firma", "unternehmen", "company");
  const headlineCol = find("position", "headline", "titel", "title", "job");
  const nameCol = firstCol < 0 && lastCol < 0 ? head.findIndex((h) => h === "name" || h === "full name" || h === "vollständiger name") : -1;
  const people: ImportedPerson[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const url = urlCol >= 0 ? r[urlCol]?.trim() : r.find((v) => /linkedin\.com\/in\//i.test(v));
    if (!url || !/linkedin\.com\/in\//i.test(url)) {
      skipped++;
      continue;
    }
    let firstName = firstCol >= 0 ? r[firstCol]?.trim() ?? "" : "";
    let lastName = lastCol >= 0 ? r[lastCol]?.trim() ?? "" : "";
    if (nameCol >= 0) {
      const parts = (r[nameCol] ?? "").trim().split(/\s+/);
      lastName = parts.length > 1 ? parts.pop()! : "";
      firstName = parts.join(" ");
    }
    const cell = (i: number) => (i >= 0 ? r[i]?.trim() ?? "" : "");
    people.push({ profileUrl: url, firstName, lastName, company: cell(companyCol), headline: cell(headlineCol) });
  }
  return { people, skipped };
}
