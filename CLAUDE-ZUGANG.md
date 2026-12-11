# Claude-Zugang (MCP)

Das Tool hat einen eigenen MCP-Server unter `<APP_URL>/mcp`, z. B. `https://linkedin.orthxbizai.com/mcp`.
Damit lassen sich alle eigenen LinkedIn-Konten aus Claude heraus abfragen und (je nach Schlüssel) bremsen.

## Einrichten

1. In der App unter **Einstellungen → Claude-Zugang** einen Schlüssel anlegen: Name, Rechte, Gültigkeit (30/90/365 Tage).
   Der Schlüssel (`lio_…`) wird nur einmal angezeigt. Gespeichert wird nur sein Hash.
2. **Claude (Web/Desktop):** Einstellungen → Konnektoren → benutzerdefinierten Konnektor hinzufügen,
   Adresse `https://linkedin.orthxbizai.com/mcp`, den Schlüssel als Token eintragen
   (wie bei CompLeadly: OAuth-Felder leer lassen, „Mit Token verbinden“).
3. **Claude Code:**
   `claude mcp add --transport http linkedin-tool https://linkedin.orthxbizai.com/mcp --header "Authorization: Bearer <SCHLÜSSEL>"`
4. Testen: „Zeig mir meine LinkedIn-Konten und die Kampagnen mit Antwortquote.“

Schlüssel lassen sich jederzeit widerrufen. Nach einem Passwortwechsel sind alle Schlüssel des Nutzers ungültig.

## Was Claude darf (Stufe 1, dieser Stand)

| Werkzeug | Stufe | Wirkung |
| --- | --- | --- |
| `konten_liste`, `kampagnen_liste`, `kampagne_details`, `leads_suchen`, `lead_details`, `antworten_liste`, `statistik`, `laeufe_liste`, `protokoll`, `limits_anzeigen`, `sperrliste_pruefen` | lesen | nur lesen |
| `konto_pausieren`, `kampagne_stoppen`, `probelauf` | bremsen | wirkt sofort, sendet nie |
| `not_aus` | bremsen, nur Verwalter | stoppt alle Konten; Bestätigung `NOT-AUS` nötig |

Schutz, der immer gilt:
- Jeder Schlüssel sieht nur die Konten seines Nutzers, auch beim Verwalter.
- Kein Werkzeug ruft Unipile oder LinkedIn auf. Der Hintergrund-Prozess arbeitet weiter nur nach Zeitplan, Limits und Sperrliste.
- Jeder Aufruf steht in `mcp_calls` (Werkzeug, Parameter, ok/Fehler); Pause/Stopp/Not-Aus zusätzlich im Konto-Protokoll mit „über Claude“.
- Höchstens 60 Aufrufe pro Minute je Schlüssel; Leads höchstens 50 je Abruf; kein Export der Sperrliste.
- Antworten von LinkedIn-Kontakten werden als Inhalt Dritter gekennzeichnet.

## Zielvision: große Freiheit, harte Grenzen bleiben im Tool

Die Rechtestufen sind in der Datenbank schon angelegt (`lesen` < `bremsen` < `anpassen` < `handeln`, jede enthält die vorherige).

| Stufe | Werkzeuge (geplant) | Stand |
| --- | --- | --- |
| lesen | alles ansehen | fertig |
| bremsen | pausieren, stoppen, Probelauf, Not-Aus | fertig |
| anpassen | Limits ändern (bis zur Obergrenze), Kampagnen anlegen/bearbeiten (Texte, Zeitplan, Suchlinks, Schritte), Kampagne starten, Leads importieren, Sperrliste ergänzen; jede Änderung mit Vorher/Nachher und `rueckgaengig` | Stufe 2 |
| handeln | Konto fortsetzen, Antwort in bestehenden Chat senden (Entwurf → Senden mit Entwurfs-ID), Antwort als bearbeitet markieren | Stufe 3 |

Harte Grenzen, die Claude nie ändern kann (nur Web-App, teils nur Verwalter):
- Maximal-Limits je Konto (Obergrenzen der Steigerung)
- Sperrliste aufheben, Leads löschen
- Auto-Pause nach LinkedIn-Warnung vorzeitig beenden
- Not-Aus aufheben, echten Versand einschalten, LinkedIn verbinden/trennen, Nutzer anlegen
- Kaltnachrichten, InMails und Einladungen einzeln per Claude (das macht nur der Ablauf mit seinen Limits)

Später: Anmeldung per OAuth 2.1 statt kopiertem Schlüssel (MCP-Spezifikation 2026-07-28).
