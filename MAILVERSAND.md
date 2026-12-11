# Mailversand einrichten (Brevo, kostenloser Tarif)

Wofür: Pause-Meldungen, Wochenbericht (Mo 14:30) und „Passwort vergessen“. Ohne Mailversand stehen Meldungen nur im Protokoll.

Brevo Free: 300 Mails pro Tag, keine Kreditkarte. Anbieter in Frankreich (EU), AVV ist in den AGB enthalten.

## Was Cedric macht (ca. 15 Minuten)

1. **Konto anlegen:** https://www.brevo.com → „Kostenlos anmelden“. Tarif „Free“ wählen, keine Zahlungsdaten nötig.
2. **Absender-Domain bestätigen:** In Brevo oben rechts auf den Namen → „Absender, Domains & dedizierte IPs“ → „Domains“ → „Domain hinzufügen“ → `orthxbizai.com`.
   Brevo zeigt 3–4 DNS-Einträge (Brevo-Code als TXT, DKIM, ggf. DMARC).
3. **DNS-Einträge bei Wix eintragen:** Wix → Domains → orthxbizai.com → „DNS-Einträge verwalten“ → die Einträge von Brevo genau so anlegen (Typ, Host, Wert). Danach in Brevo „Bestätigen“ klicken (kann bis zu ein paar Stunden dauern).
   Vorhandene MX-/SPF-Einträge für die eigene Mail nicht löschen.
4. **Absender anlegen:** „Absender“ → „Absender hinzufügen“, z. B. Name „LinkedIn-Tool“, Adresse `tool@orthxbizai.com` (muss kein echtes Postfach sein, wenn die Domain bestätigt ist).
5. **SMTP-Schlüssel erzeugen:** Name oben rechts → „SMTP & API“ → Reiter „SMTP“ → „Neuen SMTP-Schlüssel erzeugen“. Dort stehen auch Server (`smtp-relay.brevo.com`), Port (587) und Login (`…@smtp-brevo.com`). Schlüssel nur einmal sichtbar: direkt im nächsten Schritt verwenden, nicht in den Chat kopieren.
6. **Auf dem Server eintragen:** Im Terminal auf dem Laptop
   ```
   ssh -t root@5.222.96.54 bash /opt/linkedin/deploy/smtp-eintragen.sh
   ```
   Fragen beantworten (Server und Port mit Enter übernehmen). Der Schlüssel wird verdeckt abgefragt.
7. **Testen:** In der App → Einstellungen → „E-Mail-Versand“ → „Testmail an mich senden“.

## Technisch

- Variablen in `/opt/linkedin/.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`. Vor jeder Änderung legt das Skript eine Sicherung `.env.bak-…` an.
- „Passwort vergessen“ nutzt APP_URL, das docker-compose aus DOMAIN setzt (schon vorhanden).
- Anderer Anbieter geht genauso (jeder SMTP-Zugang), nur Server/Port/Login anders.
