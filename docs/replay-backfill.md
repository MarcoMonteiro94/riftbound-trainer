# Backfill dos passos guardados do replay (#1440)

Uma partida gravada sem `frozen_steps` só pode ser refeita na versão em que foi jogada
(`match_replays.engine_version`; se for `unknown`, o commit que o servidor rodava na data).
Precisa da migration `0021` no banco. Produção é do operador, com o OK do Marco.
Partidas persona × persona não gravam os passos prontos no servidor desde a #1448: rode este backfill nelas antes de publicar uma versão com regra nova.

```sh
OLD=<sha em que as partidas foram jogadas>
git worktree add --detach ../replay-backfill "$OLD" && cd ../replay-backfill
git checkout origin/main -- scripts/ops/backfill-replays.ts src/lib/db/frozen-replay-codec.ts \
  src/lib/db/target-guard.ts src/lib/sim/client/seat-names.ts \
  src/lib/sim/replay/{describe,freeze,frozen,table,table-changes}.ts
pnpm install --frozen-lockfile
DATABASE_URL=... pnpm exec tsx scripts/ops/backfill-replays.ts            # simulação
DATABASE_URL=... pnpm exec tsx scripts/ops/backfill-replays.ts --apply    # grava
```

Fora do banco local, acrescente `--allow-production`. Cada partida só é gravada se as definições
das cartas, todos os checkpoints e o estado final conferirem; as outras saem como `skip` com o
motivo, e podem ser tentadas em outra versão. `--engine-version <sha>` limita a uma versão.
`git worktree remove --force ../replay-backfill` ao terminar.
