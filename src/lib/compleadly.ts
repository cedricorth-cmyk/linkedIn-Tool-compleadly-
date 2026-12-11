/**
 * CompLeadly-Import: liest einen Export (CSV oder JSON) und entscheidet je Person,
 * ob sie nur als Verlauf übernommen und gesperrt wird oder (optional) im neuen Tool weiterläuft.
 */
import { parseCsv } from "./csv";

export type ImportMessage = { direction: "raus" | "rein"; text: string; at: Date | null };

export type CompleadlyRecord = {
  profileUrl: string;
  firstName: string;
  lastName: string;
  company: string;
  headline: string;
  /** "m" | "w" | null (CompLeadly: 1 = weiblich, 2 = männlich, 3 = unbekannt) */
  gender: "m" | "w" | null;
  hasPhoto: boolean | null;
  connected: boolean;
  connectedAt: Date | null;
  /** Erste Nachricht (Opener) gesendet */
  openerSent: boolean;
  lastMessageAt: Date | null;
  replied: boolean;
  /** Workflow- oder Kampagnenname aus CompLeadly, falls vorhanden */
  campaignHint: string;
  messages: ImportMessage[];
};

const TRUE = /^(1|true|ja|yes|wahr|x|y|j)$/i;

/** Unix-Sekunden, Millisekunden, ISO oder deutsches Datum (TT.MM.JJJJ [HH:MM]) */
export function parseDate(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number" || /^\d+$/.test(String(v).trim())) {
    const n = Number(v);
    if (!n) return null;
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return isNaN(d.getTime()) ? null : d;
  }
  const s = String(v).trim();
  const de = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/);
  if (de) {
    const d = new Date(Date.UTC(+de[3], +de[2] - 1, +de[1], +(de[4] ?? 12), +(de[5] ?? 0)));
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function bool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  return TRUE.test(String(v ?? "").trim());
}

function genderOf(v: unknown): "m" | "w" | null {
  const s = String(v ?? "").trim().toLowerCase();
  if (s === "1" || s === "w" || s.startsWith("weib") || s.startsWith("fem") || s === "frau") return "w";
  if (s === "2" || s === "m" || s.startsWith("männ") || s.startsWith("mann") || s.startsWith("male") || s === "herr") return "m";
  return null;
}

/** CompLeadly hängt manchmal den Kontaktgrad an den Namen ("Jürgen Lobach• 1.") */
export function cleanName(s: string): string {
  return s.replace(/\s*[•·]\s*\d\.?\s*$/, "").trim();
}

/** Abgekürzter oder leerer Nachname ("." oder "M.") wird geleert, Anrede nutzt dann den Vornamen */
function cleanLastName(s: string): string {
  const t = cleanName(s);
  return /^[A-Za-zÄÖÜäöü]?\.?$/.test(t) ? "" : t;
}

type Raw = Record<string, unknown>;

function pick(row: Raw, ...keys: string[]): unknown {
  const entries = Object.entries(row);
  for (const k of keys) {
    const hit = entries.find(([h]) => h.trim().toLowerCase() === k);
    if (hit && hit[1] !== "" && hit[1] !== undefined && hit[1] !== null) return hit[1];
  }
  for (const k of keys) {
    const hit = entries.find(([h]) => h.trim().toLowerCase().includes(k));
    if (hit && hit[1] !== "" && hit[1] !== undefined && hit[1] !== null) return hit[1];
  }
  return undefined;
}

/**
 * Nachrichten aus einem Export. Versteht das CompLeadly-Smart-Chat-Format
 * (messageText, messageSentFrom, timestamp, inboundMessageTimestamps) und einfache Formen ({direction, text, at}).
 */
function messagesOf(v: unknown, row: Raw = {}): ImportMessage[] {
  if (!Array.isArray(v)) return [];
  const inboundTs = new Set(((row.inboundMessageTimestamps as unknown[]) ?? []).map((t) => Number(t) < 1e12 ? Number(t) : Math.floor(Number(t) / 1000)));
  // Name des Kontoinhabers: Absender der letzten Nachricht, wenn sie vom Nutzer kam
  const owner = row.lastMessageFromUser === true ? String(row.lastMessageFrom ?? "") : "";
  const contactName = String(row.full_name ?? "").trim();
  const out: ImportMessage[] = [];
  for (const m of v as Raw[]) {
    const text = String(m.text ?? m.body ?? m.messageText ?? m.message ?? "").trim();
    if (!text) continue;
    const ts = parseDate(m.at ?? m.timestamp ?? m.date ?? m.sent_at);
    let inbound: boolean;
    if (m.messageSentFrom !== undefined) {
      const from = String(m.messageSentFrom);
      const tsSec = ts ? Math.floor(ts.getTime() / 1000) : -1;
      inbound = inboundTs.has(tsSec) || (owner ? from !== owner : contactName ? from === contactName : false);
    } else {
      const dir = String(m.direction ?? m.from ?? m.type ?? "").toLowerCase();
      inbound = ["rein", "in", "inbound", "received", "lead", "them", "contact"].includes(dir) || m.fromMe === false || m.is_sender === 0;
    }
    out.push({ direction: inbound ? "rein" : "raus", text, at: ts });
  }
  return out.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));
}

export function recordFromRaw(row: Raw): CompleadlyRecord | null {
  let url = String(pick(row, "profile_link_linkedin", "linkedin url", "linkedin", "profil-url", "profile url", "profileurl", "url") ?? "").trim();
  if (!/linkedin\.com\/in\//i.test(url)) {
    const any = Object.values(row).find((v) => typeof v === "string" && /linkedin\.com\/in\//i.test(v));
    if (!any) return null;
    url = String(any).trim();
  }
  let firstName = cleanName(String(pick(row, "first_name", "vorname", "firstname", "first name") ?? ""));
  let lastName = cleanLastName(String(pick(row, "last_name", "nachname", "lastname", "last name", "surname") ?? ""));
  if (!firstName && !lastName) {
    const full = cleanName(String(pick(row, "full_name", "name", "vollständiger name") ?? ""));
    const parts = full.split(/\s+/).filter(Boolean);
    lastName = parts.length > 1 ? cleanLastName(parts.pop()!) : "";
    firstName = parts.join(" ");
  }
  const messages = messagesOf(row.messages ?? row.verlauf ?? row.conversation, row);
  const lastMessageAt = parseDate(pick(row, "last_message", "letzte nachricht"));
  const openerRaw = pick(row, "send_opener", "opener", "nachricht 1 gesendet", "nachricht1");
  const image = pick(row, "image_link", "foto", "bild", "photo");
  return {
    profileUrl: url,
    firstName,
    lastName,
    company: String(pick(row, "company", "firma", "unternehmen") ?? "").trim(),
    headline: String(pick(row, "slogan", "headline", "job_position", "position", "titel") ?? "").trim(),
    gender: genderOf(pick(row, "gender", "geschlecht")),
    hasPhoto: image === undefined ? null : /^https?:/i.test(String(image)),
    connected: bool(pick(row, "connected", "vernetzt", "verbunden")) || row.contactDegree === 1,
    connectedAt: parseDate(pick(row, "connected_since", "vernetzt seit", "connected at", "connection date")),
    openerSent: bool(openerRaw) || messages.some((m) => m.direction === "raus"),
    lastMessageAt,
    replied: bool(pick(row, "replied", "geantwortet", "antwort")) || row.hasAnswered === true || row.hasInboundMessage === true
      || messages.some((m) => m.direction === "rein"),
    campaignHint: String(pick(row, "workflow", "kampagne", "campaign") ?? "").trim(),
    messages,
  };
}

/** Liest eine CompLeadly-Datei: JSON (Liste oder {contacts|leads|items: [...]}) oder CSV */
export function parseCompleadlyFile(text: string): { records: CompleadlyRecord[]; skipped: number } {
  const trimmed = text.replace(/^﻿/, "").trim();
  let raws: Raw[] = [];
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const data = JSON.parse(trimmed);
    raws = Array.isArray(data) ? data : [...(data.contacts ?? []), ...(data.leads ?? []), ...(data.items ?? []), ...(data.profiles ?? [])];
  } else {
    const rows = parseCsv(trimmed);
    if (rows.length < 2) return { records: [], skipped: 0 };
    const head = rows[0].map((h) => h.trim());
    raws = rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
  }
  // Leads und Chat-Verläufe können in einer Datei gemischt sein: je Profil zusammenführen
  const byUrl = new Map<string, CompleadlyRecord>();
  let skipped = 0;
  for (const raw of raws) {
    const rec = recordFromRaw(raw);
    if (!rec) {
      skipped++;
      continue;
    }
    const key = rec.profileUrl.toLowerCase().replace(/\/+$/, "");
    const prev = byUrl.get(key);
    byUrl.set(key, prev ? mergeRecords(prev, rec) : rec);
  }
  return { records: [...byUrl.values()], skipped };
}

function mergeRecords(a: CompleadlyRecord, b: CompleadlyRecord): CompleadlyRecord {
  const messages = a.messages.length >= b.messages.length ? a.messages : b.messages;
  return {
    profileUrl: a.profileUrl,
    firstName: a.firstName || b.firstName,
    lastName: a.lastName || b.lastName,
    company: a.company || b.company,
    headline: a.headline || b.headline,
    gender: a.gender ?? b.gender,
    hasPhoto: a.hasPhoto ?? b.hasPhoto,
    connected: a.connected || b.connected,
    connectedAt: a.connectedAt ?? b.connectedAt,
    openerSent: a.openerSent || b.openerSent,
    lastMessageAt: a.lastMessageAt ?? b.lastMessageAt,
    replied: a.replied || b.replied,
    campaignHint: a.campaignHint || b.campaignHint,
    messages,
  };
}

export type ImportStatus = "neu" | "vernetzt" | "nachricht1" | "nachricht2" | "geantwortet";

export type ImportDecision = {
  status: ImportStatus;
  /** true = Automatik lässt die Person in Ruhe (Sperrliste + Grund) */
  block: boolean;
  /** Läuft im neuen Tool weiter (nur mit „Laufende Sequenzen fortsetzen“) */
  continues: boolean;
  message1At: Date | null;
  message2At: Date | null;
};

const DAY = 86_400_000;

/**
 * Entscheidet je Person. Standard: alles übernehmen und sperren.
 * Mit `continueSequences` laufen nur eindeutige Fälle weiter:
 *  - vernetzt, noch keine Nachricht, Vernetzung höchstens 14 Tage alt → Nachricht 1 möglich
 *  - Nachricht 1 mit bekanntem Datum, keine Antwort, keine Nachricht 2 → Nachricht 2 möglich
 * Alles Unklare wird gesperrt (lieber eine Nachricht zu wenig als doppelt).
 */
export function decide(rec: CompleadlyRecord, continueSequences: boolean, now = new Date()): ImportDecision {
  const out = rec.messages.filter((m) => m.direction === "raus");
  const message1At = out[0]?.at ?? (rec.openerSent ? rec.lastMessageAt : null);
  const message2At = out.length >= 2 ? out[1].at : null;
  let status: ImportStatus;
  if (rec.replied) status = "geantwortet";
  else if (out.length >= 2) status = "nachricht2";
  else if (rec.openerSent) status = "nachricht1";
  else if (rec.connected) status = "vernetzt";
  else status = "neu"; // nicht vernetzt: ob eingeladen, ist aus dem Export nicht sicher erkennbar

  let continues = false;
  if (continueSequences && !rec.replied) {
    if (status === "vernetzt" && rec.connectedAt && now.getTime() - rec.connectedAt.getTime() <= 14 * DAY) continues = true;
    // Nachricht 1 bekannt und eindeutig nur eine raus (Opener ohne Verlauf zählt nur, wenn der Zeitpunkt bekannt ist)
    if (status === "nachricht1" && message1At && out.length <= 1 && rec.connected) continues = true;
  }
  return { status, block: !continues, continues, message1At, message2At };
}
