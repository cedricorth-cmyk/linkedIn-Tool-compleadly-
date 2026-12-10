#!/bin/sh
# Tägliche Datensicherung der Datenbank. Läuft im Dienst "backup" (docker-compose).
# Behält die letzten BACKUP_KEEP_DAYS Tage (Standard 14).
set -eu
KEEP="${BACKUP_KEEP_DAYS:-14}"
DIR=/backups
mkdir -p "$DIR"
while true; do
  STAMP=$(date +%Y-%m-%d_%H%M)
  FILE="$DIR/linkedin_$STAMP.sql.gz"
  if pg_dump -h db -U app -d linkedin --no-owner | gzip > "$FILE.tmp"; then
    mv "$FILE.tmp" "$FILE"
    echo "Sicherung erstellt: $FILE"
  else
    rm -f "$FILE.tmp"
    echo "Sicherung FEHLGESCHLAGEN" >&2
  fi
  find "$DIR" -name 'linkedin_*.sql.gz' -mtime +"$KEEP" -delete
  sleep 86400
done
