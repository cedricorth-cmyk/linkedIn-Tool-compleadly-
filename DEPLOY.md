# Auf den Server bringen (Schritt für Schritt)

Reihenfolge und Testplan für heute: siehe `START-HEUTE.md`.

Erst ausführen, wenn Server **und** Kosten freigegeben sind. Bis dahin läuft alles lokal im Simulationsmodus.

## 1. Server
- Hetzner Cloud, Standort Nürnberg oder Falkenstein, kleinste Maschine mit 2 GB RAM (z. B. CX22, ca. 4–5 €/Monat).
- Abbild: Ubuntu 24.04. Beim Anlegen einen SSH-Schlüssel hinterlegen, kein Passwort-Login.
- Auftragsverarbeitungsvertrag (AVV) bei Hetzner in der Konsole abschließen.

## 2. Domain
Beim Domain-Anbieter einen A-Eintrag setzen, z. B. `linkedin.orthxbizai.com` → IP des Servers. Caddy holt das HTTPS-Zertifikat danach automatisch.

## 3. Software auf dem Server
```sh
ssh root@SERVER-IP
apt update && apt -y upgrade
curl -fsSL https://get.docker.com | sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
git clone https://github.com/cedricorth-cmyk/linkedIn-Tool-compleadly-.git /opt/linkedin
cd /opt/linkedin
```
(Privates Repo: vorher einen „Deploy Key“ mit Leserechten in GitHub anlegen.)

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

Für den Unipile-Test später: `UNIPILE_DSN`, `UNIPILE_API_KEY`, `UNIPILE_WEBHOOK_SECRET` (`openssl rand -hex 24`).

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
1. In `.env` `UNIPILE_*` eintragen, `docker compose up -d`.
2. Rückmeldungen (Webhooks) bei Unipile anmelden:
   `docker compose exec worker npx tsx scripts/register-webhooks.ts`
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
