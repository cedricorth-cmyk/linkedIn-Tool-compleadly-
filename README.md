# OrthX Outreach

Eigenes Web-Tool für LinkedIn-Outreach (Ersatz für CompLeadly). Aktueller Stand: siehe [STAND.md](STAND.md).

## Technik

- **Next.js 16 + TypeScript**: Oberfläche und Server in einem Projekt, als App installierbar (PWA)
- **PostgreSQL** mit **Drizzle ORM**: Leads, Kampagnen, Verläufe, Protokoll, Sperrliste
- **Docker Compose** auf einem Server in Deutschland, **Caddy** für HTTPS
- Geplant: Zeitsteuerung über pg-boss (Etappe 2), LinkedIn über Unipile (Etappe 3)

## Lokal starten

Voraussetzung: Node.js 22 und eine PostgreSQL-Datenbank.

```bash
cp .env.example .env        # DATABASE_URL und SESSION_SECRET eintragen
npm install
npm run db:migrate          # Tabellen anlegen
SEED_PASSWORD=… npm run db:seed   # Testdaten (löscht alles!)
npm run dev                 # http://localhost:3000
```

Weitere Befehle: `npm test` (Anrede-Logik), `npm run typecheck`, `npm run lint`, `npm run build`.

Nach einer Änderung an `src/db/schema.ts`: `npm run db:generate`, dann `npm run db:migrate`.

## Ordner

- `src/app/(app)/`: Seiten nach dem Login (Übersicht, Kampagnen, Leads, Antworten, Protokoll, Sperrliste, Einstellungen) und `actions.ts` (alle Änderungen, jeweils mit Prüfung, dass die Daten dem Nutzer gehören)
- `src/app/login/`: Anmeldung
- `src/db/schema.ts`: Datenbankmodell
- `src/lib/salutation.ts`: Anrede-Regeln und Platzhalter
- `src/lib/defaults.ts`: Standard-Limits und Texte der beiden Kampagnen
- `scripts/seed.ts`: Testdaten

## Regeln

- Keine Schlüssel oder Passwörter im Code. Alles kommt über Umgebungsvariablen (`.env` lokal, Einstellungen auf dem Server).
- Kein Versand an echte Personen ohne ausdrückliches Okay.
