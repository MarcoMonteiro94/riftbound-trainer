#!/usr/bin/env bash
# Backup lógico do Postgres do docker compose (issue #995): pg_dump -Fc do banco
# da sala/app, com rotação local por dias. Uso: scripts/deploy/backup.sh [diretório]
# Env: BACKUP_DIR (default backups), BACKUP_RETENTION_DAYS (default 14);
#      o docker compose respeita COMPOSE_FILE/COMPOSE_PROJECT_NAME do ambiente.
#      Lê os nomes do banco das variáveis do próprio container postgres
#      (POSTGRES_USER/POSTGRES_DB).
# Restore: scripts/deploy/restore.sh <arquivo.dump>. Runbook em docs/DEPLOY.md.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

BACKUP_DIR="${1:-${BACKUP_DIR:-backups}}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
if ! [[ "$RETENTION_DAYS" =~ ^[0-9]+$ ]]; then
  echo "BACKUP_RETENTION_DAYS must be a non-negative integer (got \"$RETENTION_DAYS\")" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/riftbound-$stamp.dump"
tmp="$file.partial"
cleanup() { rm -f "$tmp"; }
trap cleanup EXIT

docker compose exec -T postgres sh -ec \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
  >"$tmp"
mv "$tmp" "$file"
trap - EXIT
chmod 600 "$file"

if [[ "$RETENTION_DAYS" -gt 0 ]]; then
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'riftbound-*.dump' -mtime "+$RETENTION_DAYS" -delete
else
  echo "warning: BACKUP_RETENTION_DAYS=0; skipping rotation" >&2
fi

echo "backup: $file ($(du -h "$file" | cut -f1))"
