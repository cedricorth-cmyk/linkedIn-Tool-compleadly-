# Aktueller Stand

_Zuletzt aktualisiert: 10.12.2026_

## Etappen

1. **Klickbare Version mit Testdaten**: fertig
2. **Ablaufsteuerung für beliebige Konten**: fertig, läuft gegen das simulierte LinkedIn
3. Unipile-Test nur mit Cedrics Konto: offen (braucht Server, Unipile-Zugang und Okay)
4. Weitere Konten, danach Version 2: offen

Auf Wunsch vorerst **nicht** enthalten: HubSpot-Übergabe und Montagsmeldung.

## Was das Tool jetzt kann

- Mehrere Nutzer, jeder mit eigenen LinkedIn-Konten. Jeder sieht nur seine Daten. Verwalter legen Nutzer und Konten unter „Verwaltung“ an.
- Kampagnen je Konto anlegen (leer oder als Kopie), bearbeiten, löschen, starten, stoppen, „Jetzt laufen lassen“
- Texte mit Platzhaltern `{{anrede}}`, `{{vorname}}`, `{{nachname}}`, `{{firma}}`, `{{absender}}` und Live-Vorschau
- Worker plant jeden Tag die Läufe (zufällige Startzeit im Zeitfenster) und führt die 6 Schritte aus
- Tageslimits je Konto mit wöchentlicher Steigerung, zufällige Pausen zwischen Aktionen
- Stopp bei Antwort, Absagen automatisch auf die Sperrliste, jede Nachricht nur einmal
- Auto-Pause 48 bis 72 Std. bei Warnung, Einschränkung oder Verbindungsabbruch, Meldung per E-Mail, wenn SMTP eingerichtet ist
- Webhooks von Unipile (neue Nachricht, Vernetzung, Kontostatus) und regelmäßiger Abgleich angenommener Einladungen
- LinkedIn verbinden über Unipile Hosted Auth, echter Versand nur nach dreifacher Freigabe
- Import bereits Kontaktierter (CSV, z. B. aus CompLeadly) auf die Sperrliste
- Seite „Läufe“ mit Ergebnis je Lauf, Testwerkzeug „LinkedIn-Warnung simulieren“

## In Etappe 3 mit Unipile zu prüfen

- Profilbesucher: Endpunkt laut Unipile-Blog, ohne LinkedIn Premium eingeschränkt
- Folgen: kein Endpunkt dokumentiert, das Tool besucht dann nur
- Ob ein Profilabruf mit `notify=true` als Besuch zählt
- Genaue Felder des Webhooks „new relation“; zur Sicherheit gleicht das Tool alle 3 bis 6 Std. ab
- Suche per Such-URL und Blättern (cursor)

## Offene Fragen

- Server: Hetzner in Deutschland (ca. 5 bis 10 € im Monat) buchen? Braucht Okay.
- Domain, z. B. linkedin.orthxbizai.com
- LinkedIn Premium vorhanden? (für Profilbesucher)
- CompLeadly-Export der bisher Kontaktierten vor Etappe 3 importieren

## Testdaten

`npm run db:seed` legt 72 erfundene Leads in zwei Kampagnen an. Login `test@example.com` ist Verwalter, `kollege@example.com` ein zweiter Nutzer ohne Zugriff auf diese Daten.
