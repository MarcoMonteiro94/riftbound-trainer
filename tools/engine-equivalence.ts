/**
 * Equivalência do engine contra a main (#1313): joga partidas deterministas
 * (seed fixa, randomBot nos dois assentos, decks de torneio e starters nos
 * dois assentos) e faz um hash por passo da lista de jogadas legais e do
 * estado. O hash corrente de cada partida é o SHA-256 de todos os hashes de
 * passo; comparar os digests prova que cada passo foi idêntico.
 *
 * Uso:
 *   # grava/confere 200 partidas (padrão)
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-equivalence.ts --check
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-equivalence.ts --write
 *   # lote parcial (para caber em janelas de alguns minutos)
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-equivalence.ts \
 *     --start=0 --count=100 --out=/tmp/eq-0.json
 *
 * O teste do CI (`tests/unit/engine/engine-equivalence-1313.test.ts`) roda uma
 * amostra pequena contra o fixture gravado na main.
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { botInput, botRng, randomBot } from "@/lib/sim/ai";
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
  hashState,
  hashValue,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

const TRUSTED = { trusted: true } as const;
export const EQUIVALENCE_BASE_SEED = 90000;
export const EQUIVALENCE_GAMES = 200;

export interface EquivalenceGame {
  readonly index: number;
  readonly seed: number;
  readonly steps: number;
  readonly finished: boolean;
  /** SHA-256 dos hashes de cada passo (lista legal + estado) e do estado final. */
  readonly digest: string;
}

/**
 * Configuração fixa da partida `index`: decks de torneio e starters revezando
 * os dois assentos a cada partida.
 */
export function equivalenceConfig(index: number): {
  readonly config: GameConfigInput;
  readonly defs: CardDefinitionMap;
} {
  const tournament = TOURNAMENT_DECKS[
    index % TOURNAMENT_DECKS.length
  ]! as unknown as TournamentDeck;
  const starter = STARTER_DECKS[index % STARTER_DECKS.length]! as unknown as StarterDeck;
  const defs = {
    ...starterDefinitions(),
    ...tournamentDeckDefinitions(tournament),
  } as CardDefinitionMap;
  const seed = EQUIVALENCE_BASE_SEED + index;
  const players =
    index % 2 === 0
      ? { p1: tournamentDeckConfig(tournament), p2: starterDeckConfig(starter) }
      : { p1: starterDeckConfig(starter), p2: tournamentDeckConfig(tournament) };
  const config = {
    mode: "duel",
    format: "constructed",
    seed,
    players,
  } as GameConfigInput;
  return { config, defs };
}

/** Joga uma partida inteira e devolve o digest dos hashes de passo. */
export function equivalenceGame(index: number): EquivalenceGame {
  const { config, defs } = equivalenceConfig(index);
  const seed = EQUIVALENCE_BASE_SEED + index;
  const hash = createHash("sha256");
  let state: GameState = createGame(config, defs, DEFAULT_RULES);
  const maxSteps = 2000;
  let steps = 0;
  while (state.status.kind !== "finished" && steps < maxSteps) {
    let seat: Seat | undefined;
    let legal: IntentInput[] | undefined;
    for (const candidate of SEATS) {
      const list = legalIntents(state, candidate, defs, DEFAULT_RULES, TRUSTED);
      if (list.some((intent) => intent.type !== "concede")) {
        seat = candidate;
        legal = list;
        break;
      }
    }
    if (seat === undefined || legal === undefined) {
      throw new Error(`equivalence: no acting seat at game ${index}, step ${steps}`);
    }
    hash.update(`${seat}\n${hashValue(legal)}\n${hashState(state)}\n`);
    const rng = botRng(seed, seat, state.seq);
    const input = botInput(state, seat, defs, { rng, legal, rules: DEFAULT_RULES });
    const choice = randomBot.choose(input);
    state = applyIntent(state, choice, defs, DEFAULT_RULES, TRUSTED).state;
    steps += 1;
  }
  hash.update(`final\n${hashState(state)}\n`);
  return {
    index,
    seed,
    steps,
    finished: state.status.kind === "finished",
    digest: hash.digest("hex"),
  };
}

export function equivalenceGames(start: number, count: number): EquivalenceGame[] {
  const games: EquivalenceGame[] = [];
  for (let index = start; index < start + count; index += 1) {
    games.push(equivalenceGame(index));
  }
  return games;
}

export interface EquivalenceBaseline {
  readonly baseSeed: number;
  readonly games: readonly EquivalenceGame[];
}

export function readBaseline(path: string): EquivalenceBaseline {
  return JSON.parse(readFileSync(path, "utf8")) as EquivalenceBaseline;
}

function compare(
  expected: EquivalenceBaseline,
  actual: readonly EquivalenceGame[],
): { ok: boolean; mismatches: string[] } {
  const mismatches: string[] = [];
  for (const game of actual) {
    const recorded = expected.games.find((entry) => entry.index === game.index);
    if (recorded === undefined) {
      mismatches.push(`game ${game.index}: no recorded digest`);
    } else if (
      recorded.seed !== game.seed ||
      recorded.steps !== game.steps ||
      recorded.finished !== game.finished ||
      recorded.digest !== game.digest
    ) {
      mismatches.push(
        `game ${game.index} (seed ${game.seed}): expected ${recorded.steps} steps ${recorded.digest}, ` +
          `got ${game.steps} steps ${game.digest}`,
      );
    }
  }
  return { ok: mismatches.length === 0, mismatches };
}

const isMain = process.argv[1]?.endsWith("engine-equivalence.ts") === true;
if (isMain) {
  const { values: args } = parseArgs({
    args: process.argv.slice(2),
    options: {
      start: { type: "string", default: "0" },
      count: { type: "string", default: String(EQUIVALENCE_GAMES) },
      out: { type: "string" },
      check: { type: "boolean", default: false },
      write: { type: "boolean", default: false },
      baseline: {
        type: "string",
        default: "tests/unit/engine/fixtures/engine-equivalence-1313.json",
      },
    },
  });
  const start = Number(args.start);
  const count = Number(args.count);
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(count) || count < 1) {
    throw new Error("--start and --count must be integers (start >= 0, count >= 1).");
  }
  const startedAt = Date.now();
  const games = equivalenceGames(start, count);
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (args.write || args.out !== undefined) {
    const path = args.out ?? "tests/unit/engine/fixtures/engine-equivalence-1313.json";
    // Lotes parciais são mesclados por índice; o arquivo final fica ordenado.
    let merged = games;
    if (args.start !== "0" || args.count !== String(EQUIVALENCE_GAMES)) {
      let existing: EquivalenceBaseline | null = null;
      try {
        existing = readBaseline(path);
      } catch {
        existing = null;
      }
      if (existing !== null) {
        const byIndex = new Map(existing.games.map((game) => [game.index, game]));
        for (const game of games) byIndex.set(game.index, game);
        merged = [...byIndex.values()].sort((a, b) => a.index - b.index);
      }
    }
    writeFileSync(
      path,
      `${JSON.stringify({ baseSeed: EQUIVALENCE_BASE_SEED, games: merged } satisfies EquivalenceBaseline, null, 2)}\n`,
    );
    console.log(`wrote ${games.length} games (${elapsed}s) to ${path}`);
  }
  if (args.check) {
    const baseline = readBaseline(args.baseline);
    const result = compare(baseline, games);
    if (!result.ok) {
      console.error(result.mismatches.join("\n"));
      process.exitCode = 1;
    } else {
      console.log(`ok: ${games.length} games (${elapsed}s) match ${args.baseline}`);
    }
  }
  if (!args.write && args.out === undefined && !args.check) {
    console.log(
      `${JSON.stringify({ baseSeed: EQUIVALENCE_BASE_SEED, games }, null, 2)}\n` + `(${elapsed}s)`,
    );
  }
}
