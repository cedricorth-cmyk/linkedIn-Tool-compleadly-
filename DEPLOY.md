# Auf den Server bringen (Schritt für Schritt)

Reihenfolge und Testplan für heute: siehe `START-HEUTE.md`.

Erst ausführen, wenn Server **und** Kosten freigegeben sind. Bis dahin läuft alles lokal im Simulationsmodus.

## 1. Server
- Stand 11.12.2026: Hetzner Cloud in **Helsinki**, Name `linkedin-tool`, feste IP 5.222.96.54 (Primary IP bleibt erhalten). Der erste Server wurde gelöscht, damit er mit SSH-Schlüssel neu angelegt wird. Gewünscht ist wieder **CX23** (2 vCPU, 4 GB, 5,99 €/Monat), der gerade überall ausverkauft ist; Ausweichtyp CPX12 (9,49 €). Das Formular ist ausgefüllt, Cedric bucht selbst. **Datenschutz:** Standort Finnland (EU), nicht Deutschland; im Verzeichnis der Verarbeitungstätigkeiten und in der Datenschutzerklärung so angeben. Der Hetzner-AVV gilt auch für Helsinki.
- Abbild: Ubuntu 24.04. Beim Anlegen einen SSH-Schlüssel hinterlegen, kein Passwort-Login.
- Unter „Cloud config“ den Inhalt von `deploy/cloud-init.yml` einfügen. Dann sind Docker, Firewall und Updates nach dem ersten Start schon eingerichtet (Schritt 3 verkürzt sich auf das Klonen).
- Neues Hetzner-Konto: Vor dem ersten Projekt verlangt Hetzner eine Verifizierung (Kreditkarte oder Ausweis) unter accounts.hetzner.com → Verifizierung.
- Auftragsverarbeitungsvertrag (AVV) bei Hetzner in der Konsole abschließen.

## 2. Domain
orthxbizai.com wird bei **Wix** verwaltet (Nameserver ns6/ns7.wixdns.net). In Wix: Domains → „…“ bei orthxbizai.com → DNS-Einträge verwalten → A (Host) → Eintrag hinzufügen. A-Eintrag `linkedin.orthxbizai.com` → 5.222.96.54 ist seit 11.12.2026 gesetzt. Caddy holt das HTTPS-Zertifikat danach automatisch.

## 3. Software auf dem Server
```sh
ssh root@SERVER-IP
apt update && apt -y upgrade
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
git clone https://github.com/cedricorth-cmyk/linkedIn-Tool-compleadly-.git /opt/linkedin
cd /opt/linkedin
```
(Privates Repo: vorher einen „Deploy Key“ mit Leserechten in GitHub anlegen. Mit `deploy/cloud-init.yml` liegt der Schlüssel schon auf dem Server: `cat /root/.ssh/github_deploy.pub` → GitHub → Repo → Settings → Deploy keys. Dann klonen mit `git clone git@github.com:cedricorth-cmyk/linkedIn-Tool-compleadly-.git /opt/linkedin`.)

## 4. Einstellungen (`.env`, nur auf dem Server)
```sh
cp .env.example .env
nano .env
```
Pflicht:
- `DOMAIN=linkedin.orthxbizai.com`
- `POSTGRES_PASSWORD=` → `openssl rand -base64 24`
- `SESSION_SECRET=` → `openssl rand -base64 32`
- `LINKEDIN_MODE=simulation` (bleibt so bis zum Unipile-Test)

Empfohlen: `SMTP_*` (für Warnmails und „Passwort vergessen“).

Für den Unipile-Test später (API v2, Dashboard V2): `UNIPILE_API_KEY` (aus dem Unipile-Dashboard) und `UNIPILE_WEBHOOK_SECRET` (gibt Schritt 7 aus). `UNIPILE_BASE_URL` nur setzen, wenn Unipile eine andere Adresse als `https://api.unipile.com` nennt.

## 5. Starten
```sh
docker compose up -d --build
docker compose logs -f worker   # Migrationen laufen, dann "Worker läuft"
```

## 6. Ersten Verwalter anlegen
```sh
docker compose exec -e ADMIN_EMAIL=du@firma.de -e ADMIN_NAME="Vorname Nachname" -e ADMIN_PASSWORD='langes-passwort' worker npx tsx scripts/create-admin.ts
```
Danach unter `https://DOMAIN` anmelden. Unter **Verwaltung** Impressum und Datenschutz ausfüllen.

## 7. Unipile verbinden (erst nach Freigabe)
1. In `.env` `UNIPILE_API_KEY` eintragen, `docker compose up -d`.
2. Rückmeldungen (Webhooks) bei Unipile anmelden:
   `docker compose exec worker npx tsx scripts/register-webhooks.ts`
   Die Ausgabe enthält `UNIPILE_WEBHOOK_SECRET=…`: diese Zeile in die `.env` übernehmen, dann `docker compose up -d`. Unipile signiert jede Rückmeldung damit.
3. In der App: **Einstellungen → LinkedIn verbinden** (Anmeldung läuft bei Unipile, kein Passwort bei uns).
4. CompLeadly für dieses Konto **ausschalten**.
5. Erst **Probelauf**, dann `LINKEDIN_MODE=live` setzen, `docker compose up -d`, und in der App das Konto mit „FREIGEBEN“ scharf schalten.

## Datensicherung
- Der Dienst `backup` legt täglich eine Sicherung in `/opt/linkedin/backups/` ab und behält 14 Tage.
- Zusätzlich empfohlen: Hetzner-Backups für den Server einschalten (+20 % Serverpreis) oder den Ordner `backups/` regelmäßig woandershin kopieren.

### Wiederherstellen
```sh
cd /opt/linkedin
docker compose stop app worker
gunzip -c backups/linkedin_JJJJ-MM-TT_HHMM.sql.gz | docker compose exec -T db sh -c 'dropdb -U app linkedin && createdb -U app linkedin && psql -U app -d linkedin'
docker compose start worker app
```

## Aktualisieren
```sh
cd /opt/linkedin && git pull && docker compose up -d --build
```

## Im Notfall
- In der App: **Verwaltung → Not-Aus** stoppt sofort alle Konten.
- Auf dem Server: `docker compose stop worker` stoppt jede Ablaufsteuerung.
- Zustand prüfen: `https://DOMAIN/api/health`
