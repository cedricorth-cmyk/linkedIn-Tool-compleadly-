# Aktueller Stand

_Zuletzt aktualisiert: 10.12.2026_

## Etappen

1. **Klickbare Version mit Testdaten**: fertig, wartet auf Durchsicht
2. Ablaufsteuerung (Zeitplan, Limits, Zufallspausen, Stopp bei Antwort, HubSpot über Make, Montagsmeldung): offen
3. Unipile-Test nur mit Cedrics Konto: offen
4. Die 3 weiteren Konten, danach Version 2: offen

## Was Etappe 1 kann

- Login je Nutzer, jeder sieht nur seine Daten (mit zweitem Test-Login geprüft)
- Übersicht: Status, heutige Kampagne, offene Antworten, Leads nach Status, letzte Ereignisse
- Pause-Knopf (bis zur Fortsetzung, 24, 48 oder 72 Std.)
- Kampagnen: Wochentage, Zeitfenster, alle Limits je Schritt, Texte mit Live-Vorschau der Anrede, Prüfung auf falsche Platzhalter
- Leads: Filter nach Status, Kampagne und Suche; Detailseite mit Ablauf, Verlauf, Anrede, Geschlecht setzen, sperren, Antwort simulieren
- Antworten: offene Antworten, „an HubSpot übergeben“ (noch simuliert) oder „Absage, dauerhaft sperren“
- Protokoll mit Filter, Sperrliste, Konto-Limits
- Als App installierbar (Manifest und Icons)

## Noch nicht drin (bewusst)

- Kein echter LinkedIn-Versand, keine echte HubSpot-Übergabe
- Kein Zeitplan, der von selbst läuft (Etappe 2)
- Kein Import aus CompLeadly (vor Etappe 3)
- Nutzer anlegen nur per Skript, keine Registrierung

## Offene Punkte

- LinkedIn Premium vorhanden? (für Profilbesucher wichtig)
- Montagsmeldung per E-Mail oder anders?
- Unipile: Folgen und „Profilbesuch zählt“ in Etappe 3 testen; angenommene Einladungen kommen bis zu 8 Std. verzögert
- Altersgrenze „5“ beim Zurückziehen = sehr wahrscheinlich 5 Tage
- Wer sind die 3 weiteren Konten, und wer zahlt?

## Testdaten

`npm run db:seed` legt 72 erfundene Leads in zwei Kampagnen an, dazu ein zweites Login `kollege@example.com` ohne Zugriff auf diese Daten.
