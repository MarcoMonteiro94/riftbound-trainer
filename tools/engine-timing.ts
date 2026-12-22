/**
 * Medição do caminho do bot (#1313): lista (`legalIntents`), simula (`applyIntent`),
 * projeta (`botInput`), escolhe (`heuristicBot`) e determiniza (`determinize`).
 *
 * Seeds e decks fixos (as mesmas 6 partidas do relatório da #1254: decks de
 * torneio contra starters, seed 5000 + g), então a comparação antes/depois
 * mede a mesma quantidade de passos. `--games=N` aumenta o lote (cada partida
 * extra usa a seed 5000 + g).
 *
 * Uso:
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-timing.ts
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-timing.ts --games=10 --json
 *   node --import tsx --cpu-prof --cpu-prof-dir=/tmp/prof tools/engine-timing.ts
 */

import { performance as p } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { botInput, botRng, determinize, heuristicBot, poolFromConfig } from "@/lib/sim/ai";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  starterDeckConfig,
  starterDefinitions,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type StarterDeck,
  type TournamentDeck,
} from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type Seat,
} from "@/lib/sim/engine";

const TRUSTED = { trusted: true } as const;
const BASE_SEED = 5000;

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    games: { type: "string", default: "6" },
    json: { type: "boolean", default: false },
  },
});
const gameCount = Number(args.games);
if (!Number.isInteger(gameCount) || gameCount < 1) {
  throw new Error("--games must be a positive integer.");
}

const samples: Record<string, number[]> = {
  legal: [],
  apply: [],
  project: [],
  choose: [],
  det: [],
};
const time = <R>(key: string, run: () => R): R => {
  const started = p.now();
  const result = run();
  samples[key]!.push(p.now() - started);
  return result;
};

let steps = 0;
let decisions = 0;
let options = 0;
for (let g = 0; g < gameCount; g++) {
  const tournament = TOURNAMENT_DECKS[g % TOURNAMENT_DECKS.length]! as unknown as TournamentDeck;
  const starter = STARTER_DECKS[g % 2]! as unknown as StarterDeck;
  const defs = {
    ...starterDefinitions(),
    ...tournamentDeckDefinitions(tournament),
  } as CardDefinitionMap;
  const players = {
    p1: tournamentDeckConfig(tournament),
    p2: starterDeckConfig(starter),
  };
  const cfg: GameConfigInput = {
    mode: "duel",
    format: "constructed",
    seed: BASE_SEED + g,
    players,
  } as GameConfigInput;
  let state: GameState = createGame(cfg, defs, DEFAULT_RULES);
  const pool = poolFromConfig(cfg);
  for (let i = 0; i < 2000 && state.status.kind !== "finished"; i++) {
    let seat: Seat | undefined;
    let legal: ReturnType<typeof legalIntents> | undefined;
    for (const candidate of SEATS) {
      const list = time("legal", () =>
        legalIntents(state, candidate, defs, DEFAULT_RULES, TRUSTED),
      );
      if (list.some((intent) => intent.type !== "concede")) {
        seat = candidate;
        legal = list;
        break;
      }
    }
    if (seat === undefined || legal === undefined) break;
    const rng = botRng(7, seat, state.seq);
    const input = time("project", () =>
      botInput(state, seat, defs, { rng, legal, rules: DEFAULT_RULES }),
    );
    if (i % 10 === 0) {
      try {
        time("det", () => determinize(input.view, seat, defs, pool, rng));
      } catch {
        // Determinization may reject a state; the measurement is best effort like the bot.
      }
    }
    const choice = time("choose", () => heuristicBot.choose(input));
    steps += 1;
    const actionable = legal.filter((intent) => intent.type !== "concede").length;
    if (actionable > 1) {
      decisions += 1;
      options += actionable;
    }
    state = time("apply", () => applyIntent(state, choice, defs, DEFAULT_RULES, TRUSTED)).state;
  }
}

const quantile = (values: number[], q: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return +(sorted[Math.floor(sorted.length * q)] ?? 0).toFixed(2);
};
const mean = (values: number[]): number =>
  values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;

const summary = {
  games: gameCount,
  steps,
  realPerGame: Math.round(decisions / gameCount),
  avgOptions: +(options / (decisions || 1)).toFixed(1),
  ops: Object.fromEntries(
    Object.entries(samples).map(([key, values]) => [
      key,
      {
        n: values.length,
        mean: +mean(values).toFixed(2),
        p50: quantile(values, 0.5),
        p95: quantile(values, 0.95),
      },
    ]),
  ),
  throughput: {
    legalPerSec: Math.round(1000 / (mean(samples.legal!) || 1)),
    applyPerSec: Math.round(1000 / (mean(samples.apply!) || 1)),
    simulatedMovesPerSec: Math.round(
      1000 / ((mean(samples.legal!) || 0) + (mean(samples.apply!) || 0)),
    ),
  },
};

if (args.json) {
  console.log(JSON.stringify(summary, null, 2));
} else {
  console.log({
    games: summary.games,
    steps: summary.steps,
    realPerGame: summary.realPerGame,
    avgOptions: summary.avgOptions,
  });
  for (const [key, op] of Object.entries(summary.ops)) {
    console.log(
      key.padEnd(8),
      "n",
      String(op.n).padStart(5),
      "mean",
      String(op.mean).padStart(7),
      "p50",
      String(op.p50).padStart(6),
      "p95",
      String(op.p95).padStart(7),
    );
  }
  console.log(
    `simulated moves/s ${summary.throughput.simulatedMovesPerSec} ` +
      `(legal ${summary.throughput.legalPerSec}/s, apply ${summary.throughput.applyPerSec}/s)`,
  );
}
