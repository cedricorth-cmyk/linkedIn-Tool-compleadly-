#!/usr/bin/env bash
# Trägt die SMTP-Zugangsdaten (z. B. Brevo) in /opt/linkedin/.env ein und startet app + worker neu.
# Aufruf auf dem Server:  bash /opt/linkedin/deploy/smtp-eintragen.sh
# Das Passwort wird verdeckt abgefragt und nirgends ausgegeben.
set -euo pipefail
ENV=/opt/linkedin/.env
cd /opt/linkedin

read -r -p "SMTP-Server [smtp-relay.brevo.com]: " HOST; HOST=${HOST:-smtp-relay.brevo.com}
read -r -p "Port [587]: " PORT; PORT=${PORT:-587}
read -r -p "SMTP-Login (bei Brevo z. B. 1234ab@smtp-brevo.com): " USER_
read -r -s -p "SMTP-Schlüssel/Passwort (wird nicht angezeigt): " PASS; echo
read -r -p "Absender (z. B. LinkedIn-Tool <tool@orthxbizai.com>): " FROM

[ -n "$USER_" ] && [ -n "$PASS" ] && [ -n "$FROM" ] || { echo "Abgebrochen: Login, Schlüssel und Absender sind Pflicht."; exit 1; }

cp "$ENV" "$ENV.bak-$(date +%F-%H%M)"
set_var() {
  local k=$1 v=$2
  grep -v "^${k}=" "$ENV" > "$ENV.tmp" || true
  printf '%s=%s\n' "$k" "$v" >> "$ENV.tmp"
  mv "$ENV.tmp" "$ENV"
}
set_var SMTP_HOST "$HOST"
set_var SMTP_PORT "$PORT"
set_var SMTP_USER "$USER_"
set_var SMTP_PASSWORD "$PASS"
set_var SMTP_FROM "\"$FROM\""
chmod 600 "$ENV"

docker compose up -d app worker
echo "Fertig. In der App unter Einstellungen > E-Mail-Versand auf 'Testmail an mich senden' klicken."
