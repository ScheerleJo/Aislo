#!/bin/sh
# Nächtliche Sicherung von Datenbank und Fotos (läuft im Dienst "backup").
#   docker compose run --rm backup once   -> sofort eine Sicherung anlegen
set -eu

BACKUP_DIR=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
HOUR="${BACKUP_HOUR:-3}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*"; }

backup() {
  stamp=$(date '+%Y-%m-%d_%H%M')
  mkdir -p "$BACKUP_DIR"
  # Erst in eine .tmp-Datei schreiben: eine halbe Sicherung sieht nie fertig aus.
  pg_dump --format=custom --file="$BACKUP_DIR/aislo-$stamp.dump.tmp"
  mv "$BACKUP_DIR/aislo-$stamp.dump.tmp" "$BACKUP_DIR/aislo-$stamp.dump"
  tar -czf "$BACKUP_DIR/uploads-$stamp.tar.gz.tmp" -C /uploads .
  mv "$BACKUP_DIR/uploads-$stamp.tar.gz.tmp" "$BACKUP_DIR/uploads-$stamp.tar.gz"
  find "$BACKUP_DIR" -name 'aislo-*.dump' -mtime +"$KEEP_DAYS" -delete
  find "$BACKUP_DIR" -name 'uploads-*.tar.gz' -mtime +"$KEEP_DAYS" -delete
  find "$BACKUP_DIR" -name '*.tmp' -mmin +60 -delete
  log "Sicherung fertig: aislo-$stamp.dump, uploads-$stamp.tar.gz ($(du -sh "$BACKUP_DIR" | cut -f1) gesamt)"
}

if [ "${1:-}" = "once" ]; then
  backup
  exit 0
fi

# Beim Start sichern, wenn die letzte Sicherung älter als ein Tag ist (z. B. nach Stromausfall).
if [ -z "$(find "$BACKUP_DIR" -name 'aislo-*.dump' -mtime -1 2>/dev/null | head -1)" ]; then
  backup || log "Sicherung beim Start fehlgeschlagen"
fi

while true; do
  now=$(date +%s)
  next=$(date -d "$(date +%Y-%m-%d) $(printf %02d "$HOUR"):00" +%s)
  if [ "$next" -le "$now" ]; then next=$((next + 86400)); fi
  log "Nächste Sicherung um $(date -d "@$next" '+%Y-%m-%d %H:%M')"
  sleep $((next - now))
  backup || log "Sicherung fehlgeschlagen, nächster Versuch morgen"
done
