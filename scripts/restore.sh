#!/bin/sh
# Stellt eine Sicherung wieder her (Datenbank und Fotos).
#   ./scripts/restore.sh backups/aislo-2026-12-02_0300.dump
# Die passende Foto-Sicherung (uploads-<gleicher Zeitstempel>.tar.gz) wird
# mit eingespielt, wenn sie daneben liegt.
set -eu

DUMP="${1:?Aufruf: ./scripts/restore.sh backups/aislo-<Datum>.dump}"
[ -f "$DUMP" ] || { echo "Datei nicht gefunden: $DUMP"; exit 1; }
UPLOADS="$(dirname "$DUMP")/uploads-$(basename "$DUMP" .dump | sed 's/^aislo-//').tar.gz"

printf "Aktuelle Daten werden durch %s ersetzt. Fortfahren? [j/N] " "$DUMP"
read -r answer
[ "$answer" = "j" ] || [ "$answer" = "J" ] || { echo "Abgebrochen."; exit 1; }

docker compose stop aislo
docker compose exec -T db pg_restore --username=aislo --dbname=aislo --clean --if-exists --no-owner < "$DUMP"
if [ -f "$UPLOADS" ]; then
  docker compose run --rm --no-deps --entrypoint sh -v "$(pwd)/$(dirname "$UPLOADS"):/restore:ro" aislo \
    -c "find /data/uploads -mindepth 1 -delete && tar -xzf /restore/$(basename "$UPLOADS") -C /data/uploads"
  echo "Fotos wiederhergestellt aus $UPLOADS"
else
  echo "Keine Foto-Sicherung gefunden ($UPLOADS), Fotos bleiben unverändert."
fi
docker compose start aislo
echo "Fertig."
