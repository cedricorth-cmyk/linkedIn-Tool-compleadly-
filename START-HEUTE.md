# Start: Server und Unipile-Test (Reihenfolge für heute)

Wer macht was: **Du** buchst, zahlst und gibst Schlüssel ein. **Claude** bereitet vor, prüft und wertet aus. Schlüssel und Passwörter nie in den Chat, nur in die `.env` auf dem Server.

## A. Du (ca. 30 Min., Kosten: Server ca. 5 €/Monat, Unipile 7 Tage frei)
1. **Hetzner-Konto** (hetzner.com/cloud): Server anlegen, Ubuntu 24.04, CX23 (Helsinki, weil in Deutschland ausverkauft), SSH-Schlüssel vom Laptop, Cloud-Config aus `deploy/cloud-init.yml`. Stand 11.12.: Formular vorbereitet, wartet auf freien CX23. Backups dazubuchen ist optional (+20 %).
2. **AVV** bei Hetzner in der Konsole abschließen (Datenschutz).
3. **DNS** bei deinem Domain-Anbieter: A-Eintrag `linkedin.orthxbizai.com` → IP des Servers.
4. **Unipile-Konto** (unipile.com): Testphase starten (7 Tage kostenlos). Konto auf Dashboard V2 angelegt (11.12.). API-Schlüssel erst auf dem Server in die `.env` eintragen.
5. Mir im Thread schreiben: „Server steht, IP ist …“. Das ist alles, was ich im Chat brauche.

## B. Server einrichten
Befehle stehen in `DEPLOY.md`, Schritte 3 bis 6. Wenn du magst, gehe ich sie mit dir Schritt für Schritt durch, du kopierst jeweils den Befehl ins Terminal. Zuerst bleibt `LINKEDIN_MODE=simulation`.
Ergebnis: `https://linkedin.orthxbizai.com` läuft, Login klappt, `/api/health` ist grün.

## C. Vor dem ersten echten Schritt (Pflicht)
- [ ] **CompLeadly auf deinem Konto stoppen**: alle Workflows aus, Desktop-App schließen. Nie beide gleichzeitig.
- [ ] **CompLeadly-Daten übernehmen**: Leads und Verläufe sind importiert, Standard „alle gesperrt“ (ich hole sie über den CompLeadly-Zugang, nur lesen).
- [ ] Impressum und Datenschutz unter Verwaltung ausgefüllt.
- [ ] `UNIPILE_*` in `.env`, Webhooks angemeldet (`DEPLOY.md` Schritt 7).
- [ ] LinkedIn über **Einstellungen → LinkedIn verbinden** verbunden (Anmeldung läuft bei Unipile).
- [ ] Alle Kampagnen **gestoppt**, Texte eingetragen.

## D. Test nur mit deinem Konto, in kleinen Schritten
Limits für den Test: Einladungen 1/Tag, Besuche 3/Tag, Nachrichten 1/Tag, InMails 0, Liken 0. Mit `LINKEDIN_MODE=live` läuft nichts los, bis du das Konto freigibst.
1. **Nur lesen** (nichts passiert bei LinkedIn): Verbindung zeigt „verbunden“, Profil abrufen, Profilbesucher abrufen, offene Einladungen listen. Prüft: Klappen Besuchen und Folgen (v2 hat dafür eigene Endpunkte)? Zählt ein Abruf als Besuch? Was liefern Profilbesucher ohne Premium?
2. **Probelauf** je Kampagne: zeigt, was ein Lauf tun würde, ohne etwas zu senden.
3. **Webhook-Test**: Eine Einladung an eine Person senden, die du selbst nennst (z. B. dein Zweitprofil oder ein Kollege, der Bescheid weiß). Prüfen, wann die Annahme im Tool ankommt (Unipile: bis zu 8 Std. Verzögerung, sonst Abgleich).
4. **Eine Nachricht** an dieselbe Person, dann Antwort schreiben lassen: Tool muss sofort stoppen.
5. **Einladung zurückziehen** testen.
6. Erst danach: normale Kampagne mit Mini-Limits, ein Lauf, Protokoll prüfen.

**Kein Versand an echte Fremde ohne dein ausdrückliches Okay.** Bei jeder Warnung von LinkedIn pausiert das Tool automatisch 48 bis 72 Std.

## E. Abbruch
Verwaltung → **Not-Aus**, oder auf dem Server `docker compose stop worker`.

## Danach
Limits über Wochen langsam steigern. Erst bei stabilem Lauf CompLeadly-Lizenz auslaufen lassen und die 3 weiteren Konten aufnehmen.
