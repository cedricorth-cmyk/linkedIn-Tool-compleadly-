# Aktueller Stand

_Zuletzt aktualisiert: 11.12.2026_

## Etappen

1. **Klickbare Version mit Testdaten**: fertig
2. **Ablaufsteuerung für beliebige Konten**: fertig, läuft gegen das simulierte LinkedIn
3. **Ausbau bis „bereit für Server und Unipile“**: fertig (siehe unten)
4. Server buchen und Unipile-Test nur mit Cedrics Konto: vorbereitet, Anleitung in `START-HEUTE.md`, Buchung durch Cedric. Stand 11.12.: feste IP 5.222.96.54 (Helsinki), Server wird mit SSH-Schlüssel neu angelegt, sobald CX23 wieder frei ist; DNS linkedin.orthxbizai.com bei Wix gesetzt; Unipile-Konto (Dashboard V2) angelegt, Code auf **Unipile API v2** umgestellt (Hosted Auth mit Rückleitung, signierte Webhooks); `deploy/cloud-init.yml` richtet den Server beim ersten Start ein
5. Weitere Konten: offen

Auf Wunsch vorerst **nicht** enthalten: HubSpot-Übergabe und Montagsmeldung.

## Was das Tool jetzt kann

- Mehrere Nutzer, jeder mit eigenen LinkedIn-Konten. Jeder sieht nur seine Daten. Verwalter legen Nutzer und Konten unter „Verwaltung“ an.
- Kampagnen je Konto: anlegen (leer oder Einstellungen kopieren), bearbeiten, löschen, starten, stoppen, „Jetzt laufen lassen“
- **Keine vorgebauten Nachrichtentexte.** Jede Kampagne bekommt eigene Texte. Ohne Text lässt sich die Kampagne nicht aktivieren und der Schritt wird übersprungen.
- Kampagnenseite wie CompLeadly: je Funktion Tagesfortschritt (heute X von Limit, Balken), Status und letzte Aktivität. Funktionsseiten mit Reitern „Funktion“ und „Erweitert“ (Zahl der aktiven Filter am Reiter), Geschlechtsfilter beim Besuchen, Datumshinweis beim Zurückziehen, Zeichenzähler bei Texten. CompLeadly-Rundgang: /mnt/project-files/compleadly/compleadly-rundgang.md
- Zielgruppen-Detailseite wie CompLeadly: Stand (gefunden, offen, kontaktiert, vernetzt, Antworten, übersprungen), Fortschritt der Suchlinks je Kampagne, „Warum übersprungen“, zuletzt gefundene Personen; Liste zeigt gefunden/offen. Lead-Detail: Geschlecht, eigene Anrede (hat Vorrang, auch in Nachrichten), Notiz, „Wieder aufnehmen“ bei übersprungenen Personen.
- Kalender (Kampagnen › Kalender): Woche mit Zeitleiste 6–22 Uhr (Handy: Liste je Tag) und Monat, Farben je Kampagne, ausgeführte Aktionen je Tag, Überschneidungen rot, Pause gelb.
- Tageslimit je Funktion „Automatisch“ oder „Von Hand“ (Besuchen, Vernetzen, Zurückziehen, Nachricht 1/2). Automatisch = Konto-Limit von heute (steigt mit der Rampe); Besuchen = Einladungsziel + 5. Bestehende Kampagnen bleiben „Von Hand“.
- Wochenbericht je Nutzer (Standard Mo 14:30, in Einstellungen änderbar/abschaltbar): sauber oder „bitte ansehen“, Aktionen 7 Tage mit Vorwoche, Läufe, Warnungen. Per Mail, sobald SMTP eingerichtet ist, sonst im Protokoll. Vorschau: /einstellungen/wochenbericht.
- Posteingang (Antworten): Chatliste mit Filtern Offen/Alle/Erledigt und Suche, Verlauf, Antwort von Hand zweistufig senden (zählt aufs Nachrichtenlimit, nie an Gesperrte, nicht bei Pause/Not-Aus), Infos zur Person. Ohne KI-Vorschläge.
- Funktionsreihenfolge je Kampagne (Seite "Reihenfolge ändern"): Funktionen frei sortieren, entfernen, mehrfach einfügen (max. 20). Zweiter Durchgang nutzt dieselben Einstellungen und holt nur den Rest bis zum Tageslimit nach. Ohne eigene Reihenfolge gilt der Standard.
- E-Mail-Versand: Einstellungen zeigen Status (ohne Passwort) und „Testmail an mich senden“. Zugangsdaten per deploy/smtp-eintragen.sh auf dem Server, Anleitung MAILVERSAND.md (Brevo).
- Platzhalter `{{anrede}}`, `{{vorname}}`, `{{nachname}}`, `{{firma}}`, `{{absender}}` mit Live-Vorschau
- Zielgruppe: mehrere LinkedIn-Suchlinks je Kampagne (werden nacheinander abgearbeitet), dazu Lead-Import per CSV. Dubletten und Gesperrte werden übersprungen.
- Ablauf je Lauf: Profilbesucher einladen, Besuchen und Folgen, **InMails an offene Profile**, Einladungen, Zurückziehen, Nachricht 1, Nachricht 2, **Beiträge liken**, **Unternehmensseiten folgen**
- Tageslimits je Konto mit wöchentlicher Steigerung, zufällige Pausen zwischen Aktionen
- Stopp bei Antwort, Absagen automatisch auf die Sperrliste, jede Nachricht nur einmal (auch auf Datenbank-Ebene)
- Auto-Pause bei Warnung, Einschränkung oder Verbindungsabbruch: erste in 90 Tagen 48 bis 54 Std., jede weitere 66 bis 72 Std. (wie CompLeadly 48/72). Weitere Warnungen während der Pause verlängern nicht. E-Mail mit Schritten zur Wiederherstellung
- **Probelauf**: zeigt mit Texten, was ein Lauf jetzt tun würde, ohne etwas zu senden oder zu ändern
- **Not-Aus** für alle Konten (Verwaltung), Warnung, wenn der Hintergrund-Prozess ausfällt
- **CompLeadly-Import**: Leads, Status, Vernetzungsdatum und Chat-Verläufe (CSV oder JSON im CompLeadly-Format). Standard: alle gesperrt. Optional „Laufende Sequenzen fortsetzen“ für eindeutige Fälle.
- **Kennzahlen** je Kampagne: Annahmequote, Antwortquote
- **DSGVO**: Auskunft als Datei je Person, Löschen mit Sperrlisten-Eintrag ohne Namen
- Passwort vergessen / zurücksetzen (per E-Mail), Login-Bremse, Impressum und Datenschutz (im Tool bearbeitbar)
- **Oberfläche im CompLeadly-Stil**: weiße Kopfzeile mit Laufstatus, dunkle Seitenleiste mit Symbolen, Übersicht mit „Statistik heute“ und Aktivitäten, Kampagnenliste mit Status, Tagesfortschritt und Quoten, Kampagnen-Detail mit Schritt-Tabelle. Eigenes Logo, eigene Schrift (lokal eingebunden, kein Google Fonts).
- **Claude-Zugang (MCP)**: eigener MCP-Server unter `/mcp`, Schlüssel je Nutzer mit Rechtestufe (lesen / bremsen), 11 Lese- und 4 Bremsen-Werkzeuge, nur eigene Konten, Protokoll aller Aufrufe. Anleitung und Ausbaustufen in `CLAUDE-ZUGANG.md`
- Server-Paket: Docker Compose mit täglicher Datensicherung (14 Tage), Anleitung in `DEPLOY.md`

## Prüfung 11.12.2026 (Simulator, CompLeadly-Doku, Unipile v2)

Ergebnis im Detail: `PRUEFUNG.md`. Behoben:
- Ein LinkedIn-Konto lässt sich nur noch einmal im Tool verbinden (sonst doppelte Automatik)
- Webhook: schlägt die Verarbeitung fehl, wird die Wiederholung von Unipile nicht mehr verworfen
- Nach einer Auto-Pause werden die Startwerte halbiert (Testkonten bleiben gleich), die Steigerung beginnt neu (mind. +1 je Woche); im Protokoll steht "Limits gesenkt"
- Anrede mit Titel: „Herr Dr. Müller“, Geschlecht auch bei „Dr. Hans“ erkannt
- Texthinweise in der Kampagne: über 300 Zeichen, Links, Preise
- Wochenlimit für Einladungen je Konto (Standard 100 in rollierenden 7 Tagen), einstellbar
- LinkedIn-Meldung „cannot_resend_yet“ stoppt die Einladungen für den Rest des Laufs (wurde vorher als „schon eingeladen“ übergangen)
- Zeitplaner bearbeitet Konten parallel, Kapazität gemessen (`KAPAZITAET.md`)
- **Limit-Voreinstellungen je Konto**: „Test“ (1 Einladung, 3 Besuche, 1 Nachricht, Standard für neue Konten), „Neues Konto“ (6/10/10, +2 je Woche bis 18/40/30), „Eingespielt“ (15/30/20 bis 20/40/40). Dazu Wochenlimit 100, Rückzug höchstens 25 am Tag. Alle Werte bleiben einzeln änderbar („Eigene Werte“), die Einstellungen zeigen die heutigen Limits und die Woche der Steigerung.
- **LinkedIn-Abo** wird beim Verbinden über Unipile erkannt (Basis, Premium, Sales Navigator, Recruiter). Klappt das nicht, fragt die App in den Einstellungen mit einem Klick nach. Mit Abo: „Eingespielt“ bis 150 Einladungen je 7 Tage; ohne Abo keine InMails.

## Beim Unipile-Test zu prüfen

- Pfad und Felder für das eigene Profil (`/{account}/users/me`: premium, sales_navigator, recruiter)

- Profilbesucher: v2-Endpunkt `linkedin/analytics/profile-views`, ohne LinkedIn Premium eingeschränkt
- Folgen von Personen: v2-Endpunkt `users/me/follow/{id}` (eingebaut). Unternehmensseiten folgen: laut Unipile-Support über Firmenprofil-ID + `users/me/follow/{id}` (eingebaut, im Test prüfen). Einladungen zur Firmenseite: v2 `linkedin/company/{id}/follow-requests` (nur Seiten-Admins, monatliches Kontingent; noch nicht eingebaut).
- Einladungen zurückziehen: v2 `relation-requests/{id}/cancel` (eingebaut)
- Liken: GET Beiträge, dann Reaktion mit `social_id` (laut Doku)
- InMail: neuer Chat mit `linkedin[inmail]=true`, braucht Premium. Feldnamen für „offenes Profil“ und Betreff prüfen.
- Ob der Besuch über `visit-profile` (notify_visit_token) bei der Person als Besuch erscheint
- Verzögerung des Webhooks `relation.new` (v1: bis 8 Std.); zur Sicherheit gleicht das Tool alle 3 bis 6 Std. ab

## Freigegebener Probelauf (11.12.2026)
- Anlass: Der erste echte Lauf suchte neu und traf eine andere Person als der Probelauf zeigte (LinkedIn-Suche liefert wechselnde Reihenfolge).
- Jetzt: Probelauf hält fest, wen er bearbeiten würde (runs.approval). Auf der Probelauf-Seite „Genau so echt ausführen“ (bis 30 Min. nach dem Probelauf).
- Der echte Lauf sucht dann nicht neu, übernimmt nur die gezeigten Personen, zieht nichts zurück und überspringt alle anderen. Schutznetz: ApprovedOnlyProvider weist jede Aktion an anderen Personen ab und bricht den Lauf ab.

## Merkliste (Cedric, 11.12.2026, nicht sofort)
- Statusbalken oben („kein Lauf geplant, Kampagne aktivieren“) passt sich nicht an, wenn eine Kampagne von Hand gestartet wird. Soll live zeigen: läuft gerade (Kampagne, Schritt), nächster Lauf, pausiert, Not-Aus.
- Live-Ansicht wie in CompLeadly: Unipile arbeitet über API in der Cloud, ohne sichtbaren Browser, daher gibt es keinen Live-Screenshot. Vorschlag: eigene Live-Ansicht im Tool, die sich alle paar Sekunden aktualisiert: aktueller Schritt, Ziel-Profil (Name, Foto, Link), Fortschritt je Schritt (z. B. Besuche 2/3), Countdown bis zur nächsten Aktion (zufällige Pause), Warteschlange der nächsten Profile, laufendes Protokoll. Daten kommen aus runs/log_entries; Umsetzung per Server-Sent Events oder einfachem Abfragen alle 3–5 s.
- Zielgruppe schwer zu finden: Suchlinks stehen nur in Kampagne → Bearbeiten → Feld „LinkedIn-Suchlinks“. Vorschlag: eigener Abschnitt „Zielgruppe“ oben in der Kampagne, Treffer-Vorschau (erste 10 Personen) direkt nach dem Eintragen, Hinweis auf der Kampagnenliste mit Link zum Feld.
- Sales-Navigator-Links (linkedin.com/sales/search/people…) werden heute abgelehnt. Unipile kann sie lesen, aber nur mit Sales-Navigator-Abo auf dem Konto (Cedric hat kein Premium). Einbauen, sobald ein Konto Sales Navigator hat: Formular zulassen, Abo prüfen, sonst klare Meldung.
- Profilmenü über das Namenskürzel (Cedric 11.12.): gebaut im PR „Kampagne in Funktionen“. Offen: Name/E-Mail selbst ändern, Abrechnung mit Inhalt (erst mit Kunden-Konten), E-Mail-Versand für „Passwort zurücksetzen“ (Vorschlag Brevo, Frankreich, kostenlos bis 300 Mails/Tag, SMTP; braucht Cedrics Anmeldung, dann SMTP_HOST/SMTP_FROM usw. in .env).
- Kampagne schlank (Cedric 11.12.): Liste nur mit Funktionsnamen, je Funktion eigene Seite /kampagnen/[id]/[fn] (speichert nur ihre Felder, `_fields`). Reiter Zielgruppen (Tabelle target_audiences, campaigns.audience_id; Suchlinks werden in campaigns.search_urls gespiegelt). Sales-Navigator-Links erlaubt, ohne SN-Abo im Lauf übersprungen. Offen: CompLeadly-Unterseiten (erweiterte Einstellungen je Funktion) ansehen und nachbauen.

## Später

- Einladungen zur Unternehmensseite einbauen (v2 `follow-requests`)
- HubSpot-Übergabe, Montagsmeldung, KI-Personalisierung

## Offene Fragen

- Server: Hetzner in Deutschland (ca. 5 € im Monat) buchen? Braucht Okay.
- Domain, z. B. linkedin.orthxbizai.com
- Unipile: 7 Tage kostenlos testen, danach 49 € im Monat. Braucht Okay.
- CompLeadly-Daten kurz vor dem Umstieg übernehmen (über die CompLeadly-Verbindung, kein Upload nötig)

## Testdaten

`SEED_PASSWORD=… npm run db:seed` legt erfundene Leads in zwei Kampagnen mit Beispieltexten an. Login `test@example.com` ist Verwalter, `kollege@example.com` ein zweiter Nutzer ohne Zugriff auf diese Daten.

## Erweiterte Einstellungen je Funktion (11.12.2026, Branch claude/erweiterte-einstellungen)
- Wie in CompLeadly: aufklappbarer Bereich „Erweiterte Einstellungen“ auf der Funktionsseite. Gespeichert in `settings.advanced` (jsonb, keine Migration).
- Besuchen und Folgen: Folgen an/aus, ohne Premium überspringen, Mindestanzahl Kontakte/Follower, Pflicht- und Ausschlusswörter in der Überschrift (schon vor dem Besuch), Zielgruppe zu Ende: melden oder Kampagne abschalten + Mail.
- Vernetzen: offene Profile auslassen, optionale Notiz (max. 300 Zeichen; Feldname in Unipile v2 im Test prüfen).
- Zurückziehen: nur selbst verschickte Einladungen (Standard: aus = alle, wie bisher).
- Kampagnennachricht 1/2: Ausschlusswörter in Überschrift oder Firma.
- Logik in src/engine/filters.ts, Tests in test/erweitert.test.ts.
