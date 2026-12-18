#!/usr/bin/env bash
# Derruba só o que launch.sh subiu (pelo pid gravado, nunca por nome) e limpa o estado do servidor.
# As provas (out/verify/evidence/, out/play*/, test-results/) NÃO são apagadas.
# Uso: .claude/skills/verify-riftbound/scripts/cleanup.sh
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
STATE=out/verify
if [[ -f "$STATE/server.pid" ]]; then
  PID="$(cat "$STATE/server.pid")"
  if kill -0 "$PID" 2>/dev/null; then
    # pnpm -> sh -> next-server: derruba a árvore inteira que partiu do pid gravado
    descendants() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do descendants "$c"; echo "$c"; done; }
    for c in $(descendants "$PID") "$PID"; do kill -TERM "$c" 2>/dev/null || true; done
    for _ in $(seq 1 10); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done
  fi
  echo "stopped pid $PID"
fi
rm -f "$STATE/server.pid" "$STATE/server.port"
echo "evidence kept in: out/verify/evidence"
