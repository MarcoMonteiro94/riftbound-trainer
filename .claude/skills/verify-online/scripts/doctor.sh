#!/usr/bin/env bash
# Só leitura: o stack de verificação online vale a pena dirigir?
# Processos vivos, portas nossas, build atual, Postgres/migrations, /health e /online 200.
# Uso: .claude/skills/verify-online/scripts/doctor.sh   (saída 0 = saudável)
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
STATE=out/verify/online
fail=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }

if [[ ! -f "$STATE/instance.json" ]]; then
  echo "FAIL  instance.json missing (run launch.sh first)"
  exit 1
fi

field() {
  node --input-type=module -e '
    import fs from "node:fs";
    const config = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    console.log(config[process.argv[2]] ?? "");
  ' "$STATE/instance.json" "$1" 2>/dev/null
}

NEXT_PORT="$(field nextPort)"
WS_PORT="$(field wsPort)"
NEXT_PID="$(cat "$STATE/next.pid" 2>/dev/null || echo 0)"
ONLINE_PID="$(cat "$STATE/online.pid" 2>/dev/null || echo 0)"
DB="${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:55422/postgres}"
STORE="$(field store)"

descendants() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do descendants "$c"; echo "$c"; done; }
port_owned() {
  local port="$1" pid="$2" tree
  tree="$(descendants "$pid") $pid"
  local line
  line="$(ss -ltnp "sport = :$port" 2>/dev/null)"
  [[ -n "$line" ]] || return 1
  local owner
  for owner in $(printf '%s' "$line" | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    for t in $tree; do [[ "$owner" == "$t" ]] && return 0; done
  done
  return 1
}

check "online server pid $ONLINE_PID alive (started by launch.sh)" "test $ONLINE_PID -gt 0 && kill -0 $ONLINE_PID"
check "next server pid $NEXT_PID alive (started by launch.sh)" "test $NEXT_PID -gt 0 && kill -0 $NEXT_PID"
check "port $WS_PORT owned by online pid $ONLINE_PID" "port_owned '$WS_PORT' '$ONLINE_PID'"
check "port $NEXT_PORT owned by next pid $NEXT_PID" "port_owned '$NEXT_PORT' '$NEXT_PID'"
check "build present (.next/BUILD_ID)" "test -f .next/BUILD_ID"
check "build is newer than src (no stale build)" "test -z \"\$(find src -newer .next/BUILD_ID -type f | head -1)\""
check "online server /health is 200" "test \$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$WS_PORT/health) = 200"
check "GET /online is 200" "test \$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$NEXT_PORT/online) = 200"
if [[ "$STORE" == "postgres" ]]; then
  check "Postgres reachable with online_rooms table" "DATABASE_URL='$DB' node --input-type=module -e 'import postgres from \"postgres\"; const sql = postgres(process.env.DATABASE_URL, { max: 1, connect_timeout: 3 }); const rows = await sql\`select to_regclass(\x27public.online_rooms\x27) as t\`; await sql.end(); if (!rows[0]?.t) process.exit(1);'"
fi
check "chromium installed for Playwright" "ls ~/.cache/ms-playwright | grep -q chromium"
echo "config: next :$NEXT_PORT · online ws :$WS_PORT · store $STORE · action timeout $(field actionTimeoutMs)ms · grace $(field disconnectGraceMs)ms"
echo "git: $(git rev-parse --short HEAD) $(git branch --show-current)"
exit $fail
