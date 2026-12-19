#!/usr/bin/env bash
# Sobe o stack de verificação online: Next produção (porta 3120) + servidor online
# (`src/server/online/main.ts`, porta 3001) com Postgres local. Espera os dois responderem.
# Uso: .claude/skills/verify-online/scripts/launch.sh [--rebuild]
# Env: VERIFY_ONLINE_NEXT_PORT (3120), VERIFY_ONLINE_WS_PORT (3001), VERIFY_ONLINE_ACTION_TIMEOUT_MS (300000),
#      VERIFY_ONLINE_DISCONNECT_GRACE_MS (30000), DATABASE_URL, ONLINE_STORE, VERIFY_ONLINE_MIGRATE.
# Se VERIFY_ONLINE_WS_PORT != 3001, o Next é rebuildado com NEXT_PUBLIC_ONLINE_WS_URL apontando para essa porta.
# Grava pids/logs/config em out/verify/online/. Nunca reaproveita servidor que não subiu aqui.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
STATE=out/verify/online
mkdir -p "$STATE" out/verify/evidence
NEXT_PORT="${VERIFY_ONLINE_NEXT_PORT:-3120}"
WS_PORT="${VERIFY_ONLINE_WS_PORT:-3001}"
ACTION_TIMEOUT="${VERIFY_ONLINE_ACTION_TIMEOUT_MS:-300000}"
GRACE="${VERIFY_ONLINE_DISCONNECT_GRACE_MS:-30000}"
DB="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:55422/postgres}"
STORE="${ONLINE_STORE:-postgres}"
MIGRATE="${VERIFY_ONLINE_MIGRATE:-1}"

if [[ -f "$STATE/next.pid" ]] && kill -0 "$(cat "$STATE/next.pid")" 2>/dev/null; then
  echo "already running: pid $(cat "$STATE/next.pid") on :$NEXT_PORT"; exit 0
fi
for port in "$NEXT_PORT" "$WS_PORT"; do
  if ss -ltn "sport = :$port" | grep -q LISTEN; then
    echo "port $port is owned by another process; clean it or set VERIFY_ONLINE_NEXT_PORT" >&2
    exit 1
  fi
done

check_db() {
  DATABASE_URL="$DB" node --input-type=module -e '
    import postgres from "postgres";
    const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 3 });
    try { await sql`select 1`; } finally { await sql.end(); }
  ' >/dev/null 2>&1
}
if [[ "$STORE" == "postgres" ]]; then
  if ! check_db; then
    echo "Postgres is not reachable at DATABASE_URL (default local supabase 127.0.0.1:55422). Start it or set DATABASE_URL." >&2
    exit 1
  fi
  if [[ "$MIGRATE" == "1" ]]; then
    DATABASE_URL="$DB" pnpm db:migrate >"$STATE/migrate.log" 2>&1 || { tail -20 "$STATE/migrate.log" >&2; exit 1; }
  fi
fi

WS_MARKER="$STATE/ws-port.txt"
BUILT_WS_PORT="$(cat "$WS_MARKER" 2>/dev/null || echo 3001)"
if [[ "${1:-}" == "--rebuild" || ! -f .next/BUILD_ID || "$BUILT_WS_PORT" != "$WS_PORT" ]]; then
  if [[ "$WS_PORT" == "3001" ]]; then
    NEXT_PUBLIC_E2E=1 pnpm build >"$STATE/build.log" 2>&1 || { tail -30 "$STATE/build.log" >&2; exit 1; }
  else
    NEXT_PUBLIC_E2E=1 NEXT_PUBLIC_ONLINE_WS_URL="ws://localhost:$WS_PORT/ws" pnpm build >"$STATE/build.log" 2>&1 || { tail -30 "$STATE/build.log" >&2; exit 1; }
  fi
  echo "$WS_PORT" >"$WS_MARKER"
fi

DATABASE_URL="$DB" ONLINE_STORE="$STORE" ONLINE_PORT="$WS_PORT" ONLINE_HOST=127.0.0.1 \
  ONLINE_ACTION_TIMEOUT_MS="$ACTION_TIMEOUT" ONLINE_DISCONNECT_GRACE_MS="$GRACE" \
  nohup pnpm exec tsx src/server/online/main.ts >"$STATE/online.log" 2>&1 &
echo $! >"$STATE/online.pid"
NEXT_PUBLIC_E2E=1 DATABASE_URL="$DB" nohup pnpm start --port "$NEXT_PORT" >"$STATE/next.log" 2>&1 &
echo $! >"$STATE/next.pid"

stop_started() {
  for file in next.pid online.pid; do
    if [[ -f "$STATE/$file" ]]; then
      local pid
      pid="$(cat "$STATE/$file")"
      if kill -0 "$pid" 2>/dev/null; then
        descendants() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do descendants "$c"; echo "$c"; done; }
        for c in $(descendants "$pid") "$pid"; do kill -TERM "$c" 2>/dev/null || true; done
      fi
      rm -f "$STATE/$file"
    fi
  done
}

for _ in $(seq 1 60); do
  if curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$WS_PORT/health" | grep -q 200 &&
    curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$NEXT_PORT/online" | grep -q 200; then
    NEXT_PORT="$NEXT_PORT" WS_PORT="$WS_PORT" ACTION_TIMEOUT="$ACTION_TIMEOUT" GRACE="$GRACE" STORE="$STORE" \
      node --input-type=module -e '
      import fs from "node:fs";
      const config = {
        baseUrl: "http://localhost:" + process.env.NEXT_PORT,
        nextPort: Number(process.env.NEXT_PORT),
        wsPort: Number(process.env.WS_PORT),
        actionTimeoutMs: Number(process.env.ACTION_TIMEOUT),
        disconnectGraceMs: Number(process.env.GRACE),
        store: process.env.STORE,
        startedAt: new Date().toISOString(),
        buildId: fs.readFileSync(".next/BUILD_ID", "utf8").trim(),
      };
      fs.writeFileSync("out/verify/online/instance.json", JSON.stringify(config, null, 2));
    '
    echo "ready: Next http://localhost:$NEXT_PORT (pid $(cat "$STATE/next.pid")) · online ws://127.0.0.1:$WS_PORT/ws (pid $(cat "$STATE/online.pid"))"
    exit 0
  fi
  sleep 1
done
echo "online verification stack did not become ready after 60s" >&2
tail -20 "$STATE/online.log" >&2 || true
tail -20 "$STATE/next.log" >&2 || true
stop_started
exit 1
