#!/usr/bin/env bash
# Restore de um dump `pg_dump -Fc` no Postgres do docker compose (issue #995).
# Uso: scripts/deploy/restore.sh <arquivo.dump>
# Para o app/online/caddy durante o restore, aplica o dump numa transação e
# sobe os serviços de novo (o serviço one-shot migrate roda antes do app/online).
# O docker compose respeita COMPOSE_FILE/COMPOSE_PROJECT_NAME do ambiente.
# Runbook em docs/DEPLOY.md.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <backup.dump>" >&2
  exit 1
fi
file="$1"
if [[ ! -f "$file" ]]; then
  echo "backup not found: $file" >&2
  exit 1
fi
if [[ ! -s "$file" ]]; then
  echo "backup is empty: $file" >&2
  exit 1
fi

echo "stopping app, online and caddy (postgres stays up)..." >&2
docker compose stop app online caddy >/dev/null 2>&1 || true

echo "restoring $file into postgres..." >&2
docker compose exec -T postgres sh -ec \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error' \
  <"$file"

echo "starting migrate, online, app and caddy..." >&2
docker compose up -d migrate online app caddy >/dev/null
echo "restore complete: $file" >&2
