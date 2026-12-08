#!/usr/bin/env bash
# Бэкап базы Marivanna (ТЗ 4.3): pg_dump, хранение 14 дней.
# Запуск: bun run backup   (или из cron: 0 4 * * * /path/scripts/backup.sh)
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL не задан}"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
stamp="$(date +%Y-%m-%d_%H-%M-%S)"
file="$BACKUP_DIR/marivanna-$stamp.dump"

pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner --file="$file"
find "$BACKUP_DIR" -name 'marivanna-*.dump' -type f -mtime "+$RETENTION_DAYS" -delete

echo "Бэкап: $file (хранение $RETENTION_DAYS дней)"
