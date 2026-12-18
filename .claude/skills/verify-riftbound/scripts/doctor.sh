#!/usr/bin/env bash
# Só leitura: essa instância vale a pena dirigir? Processo vivo, porta nossa, build atual, /practice responde.
# Uso: .claude/skills/verify-riftbound/scripts/doctor.sh   (saída 0 = saudável)
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
STATE=out/verify
fail=0
check() { if eval "$2" >/dev/null 2>&1; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }
PORT="$(cat $STATE/server.port 2>/dev/null || echo "${VERIFY_PORT:-3110}")"
PID="$(cat $STATE/server.pid 2>/dev/null || echo 0)"
check "server pid $PID alive (started by launch.sh)" "test $PID -gt 0 && kill -0 $PID"
check "port $PORT is owned by pid $PID (or its child)" "ss -ltnp 'sport = :$PORT' | grep -E 'pid=($PID|[0-9]+)'"
check "build present (.next/BUILD_ID)" "test -f .next/BUILD_ID"
check "build is newer than src (no stale build)" "test -z \"\$(find src -newer .next/BUILD_ID -type f | head -1)\""
check "GET /practice?seed=1&vs=bot is 200" "test \$(curl -s -o /dev/null -w '%{http_code}' http://localhost:$PORT/practice?seed=1\&vs=bot) = 200"
check "deck file scripts/play/decks/azir.json exists" "test -f scripts/play/decks/azir.json"
check "chromium installed for Playwright" "ls ~/.cache/ms-playwright | grep -q chromium"
echo "git: $(git rev-parse --short HEAD) $(git branch --show-current)"
exit $fail
