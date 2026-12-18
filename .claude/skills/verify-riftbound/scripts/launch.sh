#!/usr/bin/env bash
# Sobe o build de produção do Riftbound Trainer numa porta própria (padrão 3110) e espera ficar usável.
# Uso: .claude/skills/verify-riftbound/scripts/launch.sh [--rebuild]
# Grava out/verify/server.pid e out/verify/server.log. Nunca reaproveita um servidor que não subiu aqui.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
PORT="${VERIFY_PORT:-3110}"
STATE=out/verify
mkdir -p "$STATE"
if [[ -f "$STATE/server.pid" ]] && kill -0 "$(cat "$STATE/server.pid")" 2>/dev/null; then
  echo "already running: pid $(cat "$STATE/server.pid") on :$PORT"; exit 0
fi
if ss -ltn "sport = :$PORT" | grep -q LISTEN; then
  echo "port $PORT is owned by another process; set VERIFY_PORT to a free port" >&2; exit 1
fi
if [[ "${1:-}" == "--rebuild" || ! -f .next/BUILD_ID ]]; then
  NEXT_PUBLIC_E2E=1 pnpm build >"$STATE/build.log" 2>&1 || { tail -20 "$STATE/build.log" >&2; exit 1; }
fi
NEXT_PUBLIC_E2E=1 nohup pnpm start --port "$PORT" >"$STATE/server.log" 2>&1 &
echo $! >"$STATE/server.pid"
echo "$PORT" >"$STATE/server.port"
for _ in $(seq 1 60); do
  if [[ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/practice?seed=1&vs=bot")" == "200" ]]; then
    echo "ready: http://localhost:$PORT (pid $(cat "$STATE/server.pid"))"; exit 0
  fi
  sleep 1
done
echo "not ready after 60s; see $STATE/server.log" >&2; exit 1
