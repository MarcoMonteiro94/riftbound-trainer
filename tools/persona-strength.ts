/**
 * Força das personas contra pessoa (#1501): quem entra em Ranked contra gente.
 *
 * Cada persona do catálogo joga o deck dela com os pesos do estilo dela e SEM
 * ruído (sem erro proposital) contra a mesma régua: a heurística padrão sem
 * ruído nos 8 decks de torneio, com os assentos alternados. A partida
 * `(deck adversário, par, assento)` tem a mesma seed para todo participante.
 * Cada deck também é medido com a heurística padrão (persona que trocou de
 * deck, ou quem jogar com os pesos padrão).
 *
 * Como o estilo quase não separa personas do mesmo deck, a linha de cada persona
 * na tabela soma as partidas das personas do deck dela.
 *
 * `--player=planner` mede cada deck com o planejador de turno (orçamento de quem
 * enfrenta pessoas, sem erro nem teto de tempo) contra a mesma régua; os pares
 * alternam entre os estilos das personas do deck.
 *
 * Uso:
 *   pnpm personas:strength -- --state=/tmp/strength --shard=0/3
 *   pnpm personas:strength -- --state=/tmp/strength --only=kuroz7,deck:<id> --pairs=60
 *   pnpm personas:strength -- --state=/tmp/strength --player=planner --shard=0/3
 *   pnpm personas:strength -- --state=/tmp/strength --report-only --out=<json>
 *
 * `--state=<dir>` guarda cada partida (JSONL): um lote interrompido, fatiado em
 * processos ou aprofundado com mais pares não repete partida. O diretório é de
 * uma rodada: a chave não vê mudança no código do bot.
 *
 * Trabalho pesado: `nice -n 15` e no máximo 3 processos no PC compartilhado.
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  createHeuristicBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  playMatch,
  TURN_PLANNER_BUDGETS,
  type Bot,
  type HeuristicWeights,
} from "@/lib/sim/ai";
import {
  findTournamentDeck,
  TOURNAMENT_DECKS,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
} from "@/lib/sim/cards";
import type { GameConfigInput, Seat } from "@/lib/sim/engine";
import { PERSONAS, stableHash32 } from "@/server/online/personas";
import { wilsonInterval } from "@/server/online/personas/learning";
import {
  catalogProfile,
  createPlannerBrain,
  drainSearch,
} from "@/server/online/personas/planner-player";

export const STRENGTH_SEED = 1501;
/** 13 pares × 8 decks × 2 assentos = 208 partidas por participante. */
export const STRENGTH_PAIRS = 13;
export const STRENGTH_STRONG_DECKS = 4;
const MAX_STEPS = 2_000;
const DECK_PREFIX = "deck:";
const PLANNER_PREFIX = "planner:";

export type StrengthPlayer = "heuristic" | "planner";

export interface StrengthEntrant {
  /** Id da persona no catálogo, `deck:<id>` ou `planner:<id>` do deck. */
  readonly key: string;
  readonly deckId: string;
  readonly weights: HeuristicWeights;
}

export interface StrengthJob {
  readonly key: string;
  readonly opponentDeckId: string;
  readonly pair: number;
  readonly seat: Seat;
}

export interface StrengthGame extends StrengthJob {
  /** `null`: a partida não acabou dentro do teto de jogadas. */
  readonly won: boolean | null;
}

export interface StrengthScore {
  readonly games: number;
  readonly wins: number;
  readonly winRate: number;
  readonly low: number;
  readonly high: number;
}

export interface StrengthTable {
  readonly version: 1;
  readonly commit: string;
  readonly measuredAt: string;
  readonly opponent: "heuristic-clean";
  readonly player: StrengthPlayer;
  readonly personas: readonly (StrengthScore & { readonly id: string; readonly deckId: string })[];
  readonly decks: readonly (StrengthScore & { readonly deckId: string })[];
  /** Ids com taxa a partir da melhor persona do 4º deck mais forte. */
  readonly strong: readonly string[];
}

export function strengthEntrants(
  player: StrengthPlayer = "heuristic",
): readonly StrengthEntrant[] {
  const decks = (prefix: string): StrengthEntrant[] =>
    TOURNAMENT_DECKS.map((deck) => ({
      key: `${prefix}${deck.id}`,
      deckId: deck.id,
      weights: DEFAULT_HEURISTIC_WEIGHTS,
    }));
  if (player === "planner") return decks(PLANNER_PREFIX);
  return [
    ...PERSONAS.map((persona) => ({
      key: persona.id,
      deckId: persona.tournamentDeckId,
      weights: persona.style,
    })),
    ...decks(DECK_PREFIX),
  ];
}

/** Os pares vêm primeiro: um lote pela metade já mede todo mundo por igual. */
export function strengthJobs(keys: readonly string[], pairs: number): readonly StrengthJob[] {
  const jobs: StrengthJob[] = [];
  for (let pair = 0; pair < pairs; pair += 1) {
    for (const opponent of TOURNAMENT_DECKS) {
      for (const seat of ["p1", "p2"] as const) {
        for (const key of keys) jobs.push({ key, opponentDeckId: opponent.id, pair, seat });
      }
    }
  }
  return jobs;
}

/** Igual nos dois assentos e para todo participante. */
export function strengthSeed(opponentDeckId: string, pair: number): number {
  return stableHash32(`persona-strength:${STRENGTH_SEED}:${opponentDeckId}:${pair}`);
}

function deckById(id: string) {
  const deck = findTournamentDeck(id);
  if (deck === undefined) throw new Error(`Unknown tournament deck "${id}"`);
  return deck;
}

/** O planejador como joga contra pessoa; o estilo gira pelas personas do deck. */
function plannerBot(deckId: string, pair: number): Bot {
  const styles = PERSONAS.filter((persona) => persona.tournamentDeckId === deckId);
  const persona = styles[pair % styles.length]!;
  const brain = createPlannerBrain(persona, {
    matchId: `strength:${deckId}:${pair}`,
    profile: { ...catalogProfile(persona), errorRate: 0 },
    budget: TURN_PLANNER_BUDGETS.medium,
    ownDeck: tournamentDeckConfig(deckById(deckId)),
  });
  return { name: persona.id, choose: (input) => drainSearch(brain.search(input)) };
}

export function playStrengthGame(entrant: StrengthEntrant, job: StrengthJob): StrengthGame {
  const own = deckById(entrant.deckId);
  const opponent = deckById(job.opponentDeckId);
  const seed = strengthSeed(job.opponentDeckId, job.pair);
  const p1 = job.seat === "p1" ? own : opponent;
  const p2 = job.seat === "p1" ? opponent : own;
  const config: GameConfigInput = {
    seed,
    mode: "duel",
    players: { p1: tournamentDeckConfig(p1), p2: tournamentDeckConfig(p2) },
    setup: "interactive",
  };
  const mine = entrant.key.startsWith(PLANNER_PREFIX)
    ? plannerBot(entrant.deckId, job.pair)
    : createHeuristicBot(entrant.weights, { noise: 0 });
  const theirs = createHeuristicBot(DEFAULT_HEURISTIC_WEIGHTS, { noise: 0 });
  const match = playMatch(
    config,
    { ...tournamentDeckDefinitions(p1), ...tournamentDeckDefinitions(p2) },
    job.seat === "p1" ? { p1: mine, p2: theirs } : { p1: theirs, p2: mine },
    { maxSteps: MAX_STEPS, botSeed: seed },
  );
  return { ...job, won: match.finished ? match.winner === job.seat : null };
}

function gameSlot(job: StrengthJob): string {
  return [job.key, job.opponentDeckId, job.pair, job.seat].join("|");
}

function score(games: readonly StrengthGame[]): StrengthScore {
  const finished = games.filter((game) => game.won !== null);
  const wins = finished.filter((game) => game.won === true).length;
  const round = (value: number): number => Math.round(value * 10_000) / 10_000;
  const interval = wilsonInterval(wins, finished.length);
  return {
    games: finished.length,
    wins,
    winRate: finished.length === 0 ? 0 : round(wins / finished.length),
    low: round(interval.low),
    high: round(interval.high),
  };
}

/** Todas as personas a partir da melhor do `decks`-ésimo deck mais forte. */
export function strongestIds(
  rows: readonly { readonly id: string; readonly deckId: string; readonly winRate: number }[],
  decks: number = STRENGTH_STRONG_DECKS,
): readonly string[] {
  const sorted = [...rows].sort((a, b) => b.winRate - a.winRate || a.id.localeCompare(b.id));
  const covered = new Set<string>();
  let threshold = 0;
  for (const row of sorted) {
    covered.add(row.deckId);
    if (covered.size === decks) {
      threshold = row.winRate;
      break;
    }
  }
  return sorted.filter((row) => row.winRate >= threshold).map((row) => row.id);
}

export function strengthTable(
  games: readonly StrengthGame[],
  meta: { readonly commit: string; readonly measuredAt: string },
  player: StrengthPlayer = "heuristic",
): StrengthTable {
  const unique = [...new Map(games.map((game) => [gameSlot(game), game])).values()];
  const scoreOf = (keys: readonly string[]): StrengthScore => {
    const wanted = new Set(keys);
    return score(unique.filter((game) => wanted.has(game.key)));
  };
  const deckKey = (deckId: string): string =>
    `${player === "planner" ? PLANNER_PREFIX : DECK_PREFIX}${deckId}`;
  const personas = PERSONAS.map((persona) => ({
    id: persona.id,
    deckId: persona.tournamentDeckId,
    ...scoreOf(
      player === "planner"
        ? [deckKey(persona.tournamentDeckId)]
        : PERSONAS.filter((other) => other.tournamentDeckId === persona.tournamentDeckId).map(
            (other) => other.id,
          ),
    ),
  }))
    .filter((row) => row.games > 0)
    .sort((a, b) => b.winRate - a.winRate || a.id.localeCompare(b.id));
  const decks = TOURNAMENT_DECKS.map((deck) => ({
    deckId: deck.id,
    ...scoreOf([deckKey(deck.id)]),
  }))
    .filter((row) => row.games > 0)
    .sort((a, b) => b.winRate - a.winRate || a.deckId.localeCompare(b.deckId));
  return {
    version: 1,
    ...meta,
    opponent: "heuristic-clean",
    player,
    personas,
    decks,
    strong: strongestIds(personas),
  };
}

function readState(dir: string): StrengthGame[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".jsonl"))
    .flatMap((file) =>
      readFileSync(path.join(dir, file), "utf8")
        .split("\n")
        .flatMap((line) => {
          // Outro processo pode estar no meio de uma linha.
          try {
            return [JSON.parse(line) as StrengthGame];
          } catch {
            return [];
          }
        }),
    );
}

export function runPersonaStrength(argv: readonly string[]): StrengthTable {
  const { values } = parseArgs({
    args: argv.filter((arg) => arg !== "--"),
    options: {
      state: { type: "string" },
      pairs: { type: "string" },
      only: { type: "string" },
      shard: { type: "string" },
      player: { type: "string" },
      out: { type: "string" },
      "report-only": { type: "boolean" },
    },
  });
  if (values.state === undefined) throw new Error("--state=<dir> é obrigatório");
  const pairs = Number(values.pairs ?? STRENGTH_PAIRS);
  if (!Number.isInteger(pairs) || pairs < 1) throw new Error("--pairs precisa ser um inteiro >= 1");
  const [index, count] = (values.shard ?? "0/1").split("/").map(Number);
  if (!Number.isInteger(index) || !Number.isInteger(count) || index! < 0 || index! >= count!) {
    throw new Error("--shard=i/n precisa de 0 <= i < n");
  }
  const player = values.player ?? "heuristic";
  if (player !== "heuristic" && player !== "planner") {
    throw new Error("--player é heuristic ou planner");
  }
  const entrants = new Map(strengthEntrants(player).map((entrant) => [entrant.key, entrant]));
  const keys = values.only === undefined ? [...entrants.keys()] : values.only.split(",");
  const unknown = keys.filter((key) => !entrants.has(key));
  if (unknown.length > 0) throw new Error(`--only desconhecido: ${unknown.join(", ")}`);

  mkdirSync(values.state, { recursive: true });
  if (values["report-only"] !== true) {
    const done = new Set(readState(values.state).map(gameSlot));
    const file = path.join(values.state, `games-${player}-${index}-of-${count}.jsonl`);
    // Separa de uma linha cortada por um processo interrompido.
    appendFileSync(file, "\n");
    const jobs = strengthJobs(keys, pairs).filter(
      (job, position) => position % count! === index && !done.has(gameSlot(job)),
    );
    jobs.forEach((job, position) => {
      const game = playStrengthGame(entrants.get(job.key)!, job);
      appendFileSync(file, `${JSON.stringify(game)}\n`);
      if ((position + 1) % (player === "planner" ? 8 : 100) === 0) {
        process.stderr.write(`${position + 1}/${jobs.length}\n`);
      }
    });
  }

  const table = strengthTable(
    readState(values.state),
    {
      commit: execFileSync("git", ["rev-parse", "--short=8", "HEAD"]).toString().trim(),
      measuredAt: new Date().toISOString(),
    },
    player,
  );
  if (values.out !== undefined) writeFileSync(values.out, `${JSON.stringify(table, null, 2)}\n`);
  return table;
}

function percent(value: number): string {
  return (value * 100).toFixed(1);
}

function main(): void {
  const table = runPersonaStrength(process.argv.slice(2));
  const strong = new Set(table.strong);
  for (const row of table.personas) {
    console.log(
      `${row.id}\t${row.deckId}\t${row.games}\t${percent(row.winRate)}%\t` +
        `[${percent(row.low)}, ${percent(row.high)}]${strong.has(row.id) ? "\tforte" : ""}`,
    );
  }
  for (const row of table.decks) {
    console.log(
      `deck\t${row.deckId}\t${row.games}\t${percent(row.winRate)}%\t` +
        `[${percent(row.low)}, ${percent(row.high)}]`,
    );
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
