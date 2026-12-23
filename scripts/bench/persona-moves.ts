/**
 * Medição da #1453: partidas persona x persona com seeds fixas, pelo mesmo
 * caminho do servidor (`MatchSession` strict, legais dos dois assentos,
 * projeção do assento, heurística da persona), sem relógio nem transporte.
 * A mesma entrada dá a mesma sequência de intents, então serve para medir CPU
 * por jogada e para comparar duas versões do código jogada a jogada.
 *
 * Empacote como no deploy (o `tsx` com `NODE_ENV=production` não serve, #1359):
 *
 *   pnpm exec esbuild scripts/bench/persona-moves.ts --bundle --platform=node \
 *     --format=cjs --target=node22 --alias:@=./src --outfile=dist/persona-moves.cjs
 *   NODE_ENV=production nice -n 10 node dist/persona-moves.cjs --matches=24
 *
 * Opções: --matches=24, --first=0, --hashes=arquivo (grava o hash por partida).
 */

import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { playPersonaMatch } from "./persona-match";

const args = process.argv.slice(2);
const { values } = parseArgs({
  args: args[0] === "--" ? args.slice(1) : args,
  options: {
    matches: { type: "string", default: "24" },
    first: { type: "string", default: "0" },
    hashes: { type: "string" },
  },
});

const matches = Math.max(1, Math.trunc(Number(values.matches)));
const first = Math.max(0, Math.trunc(Number(values.first)));
const played = [];
const cpuStart = process.cpuUsage();
for (let index = first; index < first + matches; index += 1) {
  played.push(playPersonaMatch(index));
}
const cpu = process.cpuUsage(cpuStart);
const cpuMs = (cpu.user + cpu.system) / 1000;
const moves = played.reduce((sum, match) => sum + match.moves, 0);
if (values.hashes !== undefined) {
  writeFileSync(
    values.hashes,
    `${JSON.stringify(
      played.map((match) => match.hash),
      null,
      0,
    )}\n`,
  );
}
console.log(
  JSON.stringify({
    matches,
    first,
    finished: played.filter((match) => match.finished).length,
    moves,
    cpuMs: Math.round(cpuMs),
    cpuMsPerMove: Math.round((cpuMs / moves) * 1000) / 1000,
  }),
);
