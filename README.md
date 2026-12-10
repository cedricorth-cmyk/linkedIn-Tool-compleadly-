# LinkedIn-Outreach-Tool

Web-Tool für LinkedIn-Outreach für beliebig viele Nutzer und LinkedIn-Konten (Ersatz für CompLeadly). Aktueller Stand: siehe [STAND.md](STAND.md).

## Aufbau

- **Web-App** (Next.js 16, TypeScript): Login je Nutzer, Kampagnen, Leads, Antworten, Läufe, Protokoll, Sperrliste, Einstellungen, Verwaltung. Als App installierbar.
- **Worker** (`src/worker.ts`): läuft dauerhaft im Hintergrund, plant jeden Tag die Läufe und führt sie aus.
- **Datenbank**: PostgreSQL mit Drizzle ORM.
- **LinkedIn**: über `src/engine/provider.ts`. Zwei Umsetzungen:
  - `simulator.ts`: erfundenes LinkedIn, sendet nichts (Standard)
  - `unipile.ts`: echtes LinkedIn über Unipile

### Wann wird wirklich gesendet?

Nur wenn **alle drei** Bedingungen erfüllt sind (`src/engine/providers.ts`):

1. Server-Einstellung `LINKEDIN_MODE=live`
2. Das Konto ist über Unipile verbunden (Hosted Auth, kein Passwort bei uns)
3. Der Nutzer hat in „Einstellungen“ den echten Versand freigegeben (Bestätigung „FREIGEBEN“ plus Haken „CompLeadly ist aus“)

Sonst läuft alles gegen den Simulator, und oben in der App steht „Simulation“.

## Ablauf eines Laufs (`src/engine/run.ts`)

1. Profilbesucher einladen
2. Zielgruppe aus der Such-URL besuchen und folgen
3. Besuchte (mind. 2 Std. her) ohne Notiz einladen
4. Einladungen zurückziehen, die älter als X Tage sind
5. Nachricht 1 an neue Kontakte (Vernetzung höchstens X Tage alt, kein Verlauf)
6. Nachricht 2 frühestens X Tage nach Nachricht 1, nur ohne Antwort

Sicherheitsregeln: Tageslimits je Konto mit wöchentlicher Steigerung, zufällige Pausen zwischen Aktionen, zufällige Startzeit im Zeitfenster, Stopp bei jeder Antwort, Absagen automatisch auf die Sperrliste, jede Nachricht je Person höchstens einmal (auch in der Datenbank abgesichert), Auto-Pause 48 bis 72 Std. bei Warnung, Einschränkung oder Verbindungsabbruch.

## Lokal starten

Voraussetzung: Node.js 22 und PostgreSQL.

```bash
cp .env.example .env              # DATABASE_URL und SESSION_SECRET eintragen
npm install
npm run db:migrate                # Tabellen anlegen
SEED_PASSWORD=… npm run db:seed   # Testdaten (löscht alles!)
npm run dev                       # Web-App auf http://localhost:3000
npm run worker                    # Zeitplan im Hintergrund (zweites Terminal)
```

Ohne Testdaten den ersten Verwalter anlegen: `ADMIN_EMAIL=… ADMIN_NAME=… ADMIN_PASSWORD=… npm run admin:create`

## Prüfen

- `npm test`: Tests (Anrede, Zeit, Limits, Abläufe mit Simulator). Braucht eine leere Testdatenbank `linkedin_test` (oder `TEST_DATABASE_URL`).
- `npm run typecheck`, `npm run lint`, `npm run build`

Nach einer Änderung an `src/db/schema.ts`: `npm run db:generate`, dann `npm run db:migrate`.

## Server

Schritt für Schritt: [DEPLOY.md](DEPLOY.md). `docker compose up -d --build` startet Datenbank, Worker, Web-App, Caddy (HTTPS) und die tägliche Datensicherung. Werte in `.env` auf dem Server (siehe `.env.example`). Der Worker führt beim Start die Migrationen aus.

Für Unipile einmalig: `npm run unipile:webhooks` legt die Webhooks an.

## Ordner

- `src/app/(app)/`: Seiten nach dem Login und `actions.ts` (alle Änderungen, jeweils mit Prüfung, dass die Daten dem Nutzer gehören)
- `src/app/api/`: Webhooks von Unipile, LinkedIn-Verbindung, Health-Check
- `src/engine/`: Ablaufsteuerung, Zeitplaner, Ereignisse, LinkedIn-Anbindung
- `src/db/schema.ts`: Datenbankmodell
- `src/lib/`: Anrede, Login, CSV-Import, Standardwerte
- `scripts/`: Testdaten, Verwalter anlegen, Webhooks einrichten
- `test/`: Ablauf-Tests gegen die Testdatenbank

## Regeln

- Keine Schlüssel oder Passwörter im Code. Alles kommt über Umgebungsvariablen.
- Kein Versand an echte Personen ohne ausdrückliches Okay.
