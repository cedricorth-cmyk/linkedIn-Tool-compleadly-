# Prüfung vom 11.12.2026

## 1. Test im Simulator
- Build, Typprüfung, Lint: sauber. Tests: 59 von 59 grün (6 neue).
- Alle Seiten mit Testdaten geöffnet, keine Fehler. Probelauf und echter Simulationslauf für „Maschinenbau“ liefen durch:
  1 Profilbesucher eingeladen, 10 besucht, 10 gefolgt, 4 eingeladen, 4 zurückgezogen (älter als 5 Tage), 4× Nachricht 1, 1× Nachricht 2. Eine Antwort stoppte die Person sofort.
- Anrede geprüft: „Herr Lange“ bei „Lange, MBA“, nur Vorname bei „K.“ oder „.“.
- Datentrennung: Der zweite Nutzer bekommt bei Kampagne, Lead und Export des ersten Nutzers „nicht gefunden“, die Verwaltung leitet ihn um.

## 2. Abgleich mit CompLeadly (Wissensdatenbank)
| CompLeadly-Empfehlung | Tool |
|---|---|
| Workflows eines Kontos laufen nacheinander, nie parallel | erfüllt (ein Lauf je Konto gleichzeitig) |
| Tageslimit gilt je Konto über alle Workflows | erfüllt |
| Zurückziehen höchstens 25 am Tag | erfüllt (15) |
| Mengen langsam steigern und nach Pausen senken | Steigerung ja; nach Auto-Pause jetzt Neustart der Steigerung |
| Einladungen ohne Notiz | erfüllt |
| Texte höchstens 300 Zeichen, keine Links, keine Preise | jetzt Hinweis in der Kampagne. Deine Nachricht 2 hat rund 340 Zeichen. |
| Opener ohne Bedarfsfrage, Angebot erst im Follow-up | Hinweis: Deine Nachricht 1 stellt schon eine Bedarfsfrage. Bewusst entscheiden. |
| Laufzeit höchstens 16 Std. am Tag | Zeitfenster frei einstellbar, Standard deutlich kürzer |
| LinkedIn-Wochenlimit ca. 150 bis 200 Einladungen | bei 5 bis 14 am Tag weit darunter |

## 3. Unipile v2
- Empfohlen (Unipile-Doku): Einladungen ohne Notiz ca. 150 pro Woche, Profilabrufe ca. 100 am Tag, Unipile-eigene Bremse 50 Einladungen am Tag, Chats lesen 100 am Tag, Aktionen zufällig über den Tag verteilen. Das Tool bleibt mit den geplanten Werten darunter.
- Preis (unipile.com/pricing-api): bis 10 Konten 49 € im Monat, 11 bis 50 Konten 5 € je Konto, abgerechnet nach Höchstzahl im 30-Tage-Zeitraum.

## 4. Mehrere getrennte Konten: Befund
Gut:
- Jedes LinkedIn-Konto hat eigene Limits, eigene Steigerung, eigene Pause, eigene Sperrliste, eigenes Protokoll.
- Jeder Nutzer sieht nur seine Konten. Unipile-Anmeldung je Konto über Hosted Auth, keine Passwörter im Tool.
- Ein Lauf je Konto gleichzeitig, Konten laufen unabhängig. Not-Aus für alle.

Behoben (dieser PR):
- Dasselbe LinkedIn-Konto konnte an zwei Konten im Tool hängen. Dann wäre doppelt automatisiert worden. Jetzt gesperrt (Datenbank und Anmeldung).
- Webhook-Ereignisse konnten bei einem Fehler verloren gehen. Jetzt verarbeitet die Wiederholung sie.

Offen, für Version mit weiteren Konten (größer, daher nicht in diesem PR):
1. **Arbeitsbereich je Kunde**: Heute gehört ein LinkedIn-Konto genau einem Nutzer. Soll ein Kunde mit Assistenz arbeiten oder du als Verwalter mitlesen, braucht es eine Ebene „Firma“ mit Rollen (Inhaber, Mitarbeiter, Nur lesen).
2. **Gemeinsame Sperrliste je Firma**: Widerspricht jemand Konto A, sollte Konto B derselben Firma die Person auch nicht anschreiben. Heute gilt die Sperrliste nur je Konto.
3. **Keine Doppelansprache innerhalb einer Firma**: Zwei Konten derselben Firma könnten dieselbe Person einladen. Prüfung über alle Konten einer Firma.
4. **Datenschutz je Kunde**: AVV mit jedem Kunden, Löschung aller Daten eines Kunden auf Knopfdruck, Aufbewahrungsfrist für Protokolle (z. B. 12 Monate).
5. **Meldungen je Konto**: Auto-Pause-Mail geht an den Nutzer. Zusätzlich Kopie an dich als Verwalter.
6. **Verwalter-Übersicht**: Status aller Konten (verbunden, pausiert, letzte Läufe) auf einen Blick, ohne in fremde Leads zu sehen.
7. **Fehler 401 von Unipile** (falscher Schlüssel) pausiert heute jedes Konto einzeln. Besser: einmal global melden.
8. **Zeitzone** ist fest Europe/Berlin. Reicht für DACH.
