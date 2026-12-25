#!/bin/sh
# Roda o bench das personas (#1356) num container com a cota de CPU da Fly.
# O setup roda com 1 CPU; no "bench-ready" a cota passa a QUOTA_US a cada 80 ms,
# sem saldo acumulado (saldo esgotado, regime contínuo). Com saldo, a CPU do servidor é
# só mais lenta que a daqui (~40%, #1499): PERIOD_US=10000 QUOTA_US=4000, sem os freios
# longos que o período de 80 ms criaria.
#
# Uso: QUOTA_US=5000 sh scripts/bench/persona-fly-quota.sh [opções do bench]
#   5000 = shared-cpu-1x (6,25%); 10000 = shared-cpu-2x; 80000 = 1 CPU inteira.
#   PERIOD_US (padrão 80000): o período em que QUOTA_US é reposta.
set -eu
quota=${QUOTA_US:-5000}
period=${PERIOD_US:-80000}
name=riftbound-persona-bench
root=$(cd "$(dirname "$0")/../.." && pwd)
log=$(mktemp)
pnpm --dir "$root" exec esbuild scripts/bench/persona-tables-load.ts --bundle --platform=node \
  --format=cjs --target=node22 --alias:@=./src --outfile=dist/persona-bench.cjs --log-level=warning
docker run --rm --name "$name" --cpuset-cpus=0 --memory=512m \
  --cpu-period=80000 --cpu-quota=80000 -e NODE_ENV=production \
  -v "$root/dist:/bench:ro" node:22-alpine \
  node /bench/persona-bench.cjs --settle-ms=2000 "$@" 2>"$log" &
pid=$!
while kill -0 "$pid" 2>/dev/null && ! grep -q bench-ready "$log"; do sleep 0.2; done
docker update --cpu-period="$period" --cpu-quota="$quota" "$name" >/dev/null 2>&1 || true
status=0
wait "$pid" || status=$?
grep -v bench-ready "$log" >&2 || true
rm -f "$log"
exit "$status"
