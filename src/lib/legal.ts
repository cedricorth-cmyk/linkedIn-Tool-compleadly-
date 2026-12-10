import { getSetting } from "@/engine/settings";

/** Vorlagen. Der Verwalter ersetzt die Platzhalter in [eckigen Klammern] unter „Verwaltung“. */
export const DEFAULT_IMPRESSUM = `Angaben gemäß § 5 DDG

[Name / Firma]
[Straße Hausnummer]
[PLZ Ort]

Kontakt
E-Mail: [E-Mail]
Telefon: [Telefon]

Umsatzsteuer: Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.

Verantwortlich für den Inhalt: [Name], Anschrift wie oben`;

export const DEFAULT_DATENSCHUTZ = `Datenschutzerklärung

1. Verantwortlicher
[Name / Firma], [Anschrift], [E-Mail]

2. Welche Daten verarbeitet werden
Für Nutzer dieses Tools: Name, E-Mail-Adresse, Passwort (nur verschlüsselt gespeichert), Anmeldezeitpunkte und Protokolle der Aktionen.
Für Kontakte auf LinkedIn: Name, Profiladresse, Firma, Position, Profilbild vorhanden ja/nein, Status der Kontaktaufnahme und Nachrichtenverlauf.

3. Zweck und Rechtsgrundlage
Bereitstellung des Tools für angemeldete Nutzer (Art. 6 Abs. 1 lit. b DSGVO). Kontaktaufnahme mit Geschäftskontakten auf LinkedIn auf Grundlage berechtigter Interessen an der Geschäftsanbahnung (Art. 6 Abs. 1 lit. f DSGVO).

4. Empfänger und Auftragsverarbeiter
Hosting: [Hoster, z. B. Hetzner Online GmbH, Gunzenhausen, Deutschland]
LinkedIn-Schnittstelle: [Unipile SAS, Frankreich]
Mit allen Auftragsverarbeitern bestehen Verträge nach Art. 28 DSGVO.

5. Speicherdauer
Daten werden gelöscht, sobald sie für den Zweck nicht mehr nötig sind. Wer widerspricht, wird gesperrt; dafür bleibt nur die Profiladresse auf einer Sperrliste gespeichert, damit keine erneute Ansprache erfolgt.

6. Ihre Rechte
Auskunft, Berichtigung, Löschung, Einschränkung, Datenübertragbarkeit und Widerspruch (Art. 15 bis 21 DSGVO). Beschwerde bei einer Aufsichtsbehörde, z. B. [Der Hamburgische Beauftragte für Datenschutz und Informationsfreiheit].

7. Cookies
Das Tool setzt nur ein technisch notwendiges Cookie für die Anmeldung. Es gibt kein Tracking.

Stand: [Datum]`;

export async function legalText(kind: "impressum" | "datenschutz") {
  const v = await getSetting<string>(kind);
  return v ?? (kind === "impressum" ? DEFAULT_IMPRESSUM : DEFAULT_DATENSCHUTZ);
}
