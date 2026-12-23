#!/bin/sh
# Prova da #1453: a sequência de intents de cada partida persona x persona é a
# mesma na base e na árvore atual. Empacota as duas e compara o hash por partida.
#
# Uso: sh scripts/bench/persona-equivalence.sh [base=origin/main] [partidas=200]
set -eu
base=${1:-origin/main}
matches=${2:-200}
root=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
mkdir "$work/base"
git -C "$root" archive "$base" src tsconfig.json package.json | tar x -C "$work/base"
mkdir -p "$work/base/scripts/bench"
cp "$root"/scripts/bench/persona-match.ts "$root"/scripts/bench/persona-moves.ts "$work/base/scripts/bench/"
ln -s "$root/node_modules" "$work/base/node_modules"
for side in base head; do
  dir=$root
  if [ "$side" = base ]; then dir=$work/base; fi
  (cd "$dir" && "$root/node_modules/.bin/esbuild" scripts/bench/persona-moves.ts --bundle \
    --platform=node --format=cjs --target=node22 --alias:@=./src \
    --log-level=error --outfile="$work/$side.cjs")
  printf '%s: ' "$side"
  NODE_ENV=production nice -n 10 node "$work/$side.cjs" --matches="$matches" --hashes="$work/$side.json"
done
if cmp -s "$work/base.json" "$work/head.json"; then
  echo "IDENTICAL: $matches matches ($base vs working tree)"
else
  echo "DIFFERENT: compare $work/base.json and $work/head.json" >&2
  exit 1
fi
