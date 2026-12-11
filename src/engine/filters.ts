/**
 * Erweiterte Einstellungen (wie in CompLeadly): wann eine Person übersprungen wird.
 * Reine Funktionen, damit sie leicht zu testen sind.
 */
import type { CampaignAdvanced } from "@/db/schema";
import type { Profile } from "./provider";

/** "Geschäftsführer, Inhaber; CEO" -> ["geschäftsführer", "inhaber", "ceo"] */
export function parseWords(text: string): string[] {
  return [...new Set(text.split(/[,;\n]+/).map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, 50);
}

const has = (text: string, word: string) => text.toLowerCase().includes(word);

/** Prüft die Profil-Überschrift. Unbekannte Überschrift: nicht vorab aussortieren (null). */
export function headlineSkip(adv: CampaignAdvanced | undefined, headline: string | null | undefined): string | null {
  if (!adv || headline == null) return null;
  const hit = adv.excludeWords?.find((w) => has(headline, w));
  if (hit) return `Ausschlusswort „${hit}“`;
  if (adv.requireWords?.length && !adv.requireWords.some((w) => has(headline, w))) return "kein Pflichtwort in der Überschrift";
  return null;
}

/** Nach dem Besuch: Premium, Kontakte, Follower (nur prüfen, wenn LinkedIn den Wert liefert) */
export function profileSkip(adv: CampaignAdvanced | undefined, p: Pick<Profile, "premium" | "connections" | "followers" | "headline">): string | null {
  if (!adv) return null;
  if (adv.skipNonPremium && p.premium === false) return "kein Premium";
  if (adv.minConnections && p.connections != null && p.connections < adv.minConnections) return `unter ${adv.minConnections} Kontakte`;
  if (adv.minFollowers && p.followers != null && p.followers < adv.minFollowers) return `unter ${adv.minFollowers} Follower`;
  return headlineSkip(adv, p.headline);
}

/** Kampagnennachricht: Ausschlusswörter in Überschrift oder Firma */
export function messageSkip(adv: CampaignAdvanced | undefined, lead: { headline: string | null; company: string | null }): string | null {
  const words = adv?.messageExcludeWords ?? [];
  const text = `${lead.headline ?? ""} ${lead.company ?? ""}`;
  const hit = words.find((w) => has(text, w));
  return hit ? `Ausschlusswort „${hit}“` : null;
}

/** Geschlechtsfilter vor dem Besuch (Geschlecht aus dem Vornamen geschätzt, null = unsicher) */
export function genderSkip(adv: CampaignAdvanced | undefined, gender: "m" | "w" | null | undefined): string | null {
  const want = adv?.gender ?? "alle";
  if (want === "alle") return null;
  if (!gender) return "Geschlecht unsicher";
  if (want === "m" && gender !== "m") return "Geschlechtsfilter: nur Männer";
  if (want === "w" && gender !== "w") return "Geschlechtsfilter: nur Frauen";
  return null;
}
