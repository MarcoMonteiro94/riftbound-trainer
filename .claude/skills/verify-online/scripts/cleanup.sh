#!/usr/bin/env bash
# Derruba só o que launch.sh subiu (pelos pids gravados, nunca por nome) e limpa o estado do servidor.
# As provas (out/verify/evidence/) NÃO são apagadas.
# Uso: .claude/skills/verify-online/scripts/cleanup.sh
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"
STATE=out/verify/online
descendants() { local c; for c in $(pgrep -P "$1" 2>/dev/null); do descendants "$c"; echo "$c"; done; }
for file in next.pid online.pid; do
  if [[ -f "$STATE/$file" ]]; then
    PID="$(cat "$STATE/$file")"
    if kill -0 "$PID" 2>/dev/null; then
      for c in $(descendants "$PID") "$PID"; do kill -TERM "$c" 2>/dev/null || true; done
      for _ in $(seq 1 10); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done
    fi
    echo "stopped $(basename "$file" .pid) pid $PID"
    rm -f "$STATE/$file"
  fi
done
rm -f "$STATE/instance.json"
echo "evidence kept in: out/verify/evidence"
