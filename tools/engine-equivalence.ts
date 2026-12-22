/**
 * Equivalência do engine contra a main (#1313): joga partidas deterministas
 * (seed fixa, randomBot nos dois assentos; 180 partidas de torneio × starter
 * e 20 de catalogDeck/catalogMatch) e faz um hash por passo da lista de
 * jogadas legais e do estado. O hash corrente de cada partida é o SHA-256 de
 * todos os hashes de passo; comparar os digests prova que cada passo foi
 * idêntico.
 *
 * Uso (não há baseline nem fixture padrão: grave na main e confira na branch):
 *   # na main, grava a linha de base das 200 partidas
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-equivalence.ts \
 *     --out=/tmp/engine-equivalence-main.json
 *   # na branch, confere contra esse arquivo
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-equivalence.ts \
 *     --check --baseline=/tmp/engine-equivalence-main.json
 *   # lote parcial (mescla no --out quando o índice não começa em 0 ou count < 200)
 *   pnpm exec tsx --tsconfig tsconfig.json tools/engine-equivalence.ts \
 *     --start=0 --count=100 --out=/tmp/eq-0.json
 *   # sem --out/--check: imprime o JSON das partidas no stdout
 *
 * O teste de invariantes do CI (`tests/unit/engine/effect-filters-1313.test.ts`)
 * não depende deste arquivo; esta ferramenta é a prova pontual contra a main.
 */

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { botInput, botRng, randomBot } from "@/lib/sim/ai";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  catalogDeck,
  catalogMatch,
  deckableLegendNames,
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
/** As últimas partidas usam decks legais sorteados do catálogo (`catalogDeck`/`catalogMatch`). */
export const EQUIVALENCE_CATALOG_GAMES = 20;
const CATALOG_START = EQUIVALENCE_GAMES - EQUIVALENCE_CATALOG_GAMES;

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
  const seed = EQUIVALENCE_BASE_SEED + index;
  if (index >= CATALOG_START) {
    const position = index - CATALOG_START;
    const legends = deckableLegendNames();
    const firstLegend = legends[position % legends.length]!;
    const secondLegend = legends[(position + 1) % legends.length]!;
    return catalogMatch(seed, catalogDeck(firstLegend, seed), catalogDeck(secondLegend, seed + 1));
  }
  const tournament = TOURNAMENT_DECKS[
    index % TOURNAMENT_DECKS.length
  ]! as unknown as TournamentDeck;
  const starter = STARTER_DECKS[index % STARTER_DECKS.length]! as unknown as StarterDeck;
  const defs = {
    ...starterDefinitions(),
    ...tournamentDeckDefinitions(tournament),
  } as CardDefinitionMap;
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
      baseline: { type: "string" },
    },
  });
  const start = Number(args.start);
  const count = Number(args.count);
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(count) || count < 1) {
    throw new Error("--start and --count must be integers (start >= 0, count >= 1).");
  }
  if (args.check && args.baseline === undefined) {
    throw new Error("--check requires --baseline=<file> (gravado na main com --out=<file>).");
  }
  const startedAt = Date.now();
  const games = equivalenceGames(start, count);
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (args.out !== undefined) {
    const path = args.out;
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
    const baselinePath = args.baseline!;
    const baseline = readBaseline(baselinePath);
    const result = compare(baseline, games);
    if (!result.ok) {
      console.error(result.mismatches.join("\n"));
      process.exitCode = 1;
    } else {
      console.log(`ok: ${games.length} games (${elapsed}s) match ${baselinePath}`);
    }
  }
  if (args.out === undefined && !args.check) {
    console.log(
      `${JSON.stringify({ baseSeed: EQUIVALENCE_BASE_SEED, games }, null, 2)}\n` + `(${elapsed}s)`,
    );
  }
}
