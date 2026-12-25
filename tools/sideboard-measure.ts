/**
 * Planos de sideboard das personas (#1514): que troca ganha partidas, por deck e
 * por Legend do oponente.
 *
 * A persona joga o deck com e sem a troca contra a heurística sem ruído no deck
 * do oponente, assentos alternados, mesma seed. A troca é feita no lugar da
 * carta que sai, então a ordem embaralhada das outras cartas não muda.
 *
 * Quatro etapas, cada uma retomável pelo mesmo `--state`:
 *   screen1  todos os candidatos, 16 pares por confronto;
 *   screen2  mais 16 pares só para quem não ficou claramente abaixo de não trocar:
 *            o confronto (mais de 1 erro padrão) ou o pacote somado (IC95%);
 *   deepen   o melhor candidato de cada confronto ganha mais 32 pares;
 *   confirm  os escolhidos (ganho >= 2 pontos em 64 pares), em 64 pares de seeds novas
 *            (`--pairs=128` aprofunda os que vão para a tabela). Com
 *            `--player=planner` só os que ganharam na confirmação, em seeds que
 *            a heurística não usou (32 pares por padrão).
 *
 * Uso:
 *   pnpm personas:sideboard -- --state=/tmp/sb --stage=screen1 --shard=0/2
 *   pnpm personas:sideboard -- --state=/tmp/sb --stage=confirm --player=planner
 *   pnpm personas:sideboard -- --state=/tmp/sb --report --out=<json>
 *
 * Trabalho pesado: `nice -n 15` e no máximo 2 processos no PC compartilhado.
 */

import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createHeuristicBot, playMatch, TURN_PLANNER_BUDGETS, type Bot } from "@/lib/sim/ai";
import {
  applySideboard,
  cardIdOf,
  findTournamentDeck,
  TOURNAMENT_DECKS,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type SideboardSwap,
  type TournamentDeck,
} from "@/lib/sim/cards";
import type { DeckConfig, GameConfigInput, Seat } from "@/lib/sim/engine";
import { PERSONAS, stableHash32 } from "@/server/online/personas";
import {
  catalogProfile,
  createPlannerBrain,
  drainSearch,
} from "@/server/online/personas/planner-player";

export const SIDEBOARD_SEED = 1514;
export const SCREEN_PAIRS = 32;
/** A triagem corta na metade quem está claramente abaixo de não trocar. */
export const HALF_SCREEN_PAIRS = SCREEN_PAIRS / 2;
export const DEEPEN_PAIRS = 32;
export const CONFIRM_PAIRS = 64;
export const PLANNER_PAIRS = 32;
/** Ganho mínimo na escolha para um plano ir à confirmação. */
export const MIN_PICK_GAIN = 0.02;
export const NO_PLAN = "none";
const MAX_STEPS = 2_000;

export type MeasurePlayer = "heuristic" | "planner";
export type Stage = "pick" | "confirm";

export interface PlanCandidate {
  readonly id: string;
  readonly deckId: string;
  /** Decks adversários contra os quais a troca faz sentido. */
  readonly opponents: readonly string[];
  readonly swaps: readonly SideboardSwap[];
}

const KENNEN = "kennen-heart-of-the-tempest";
const SETT = "sett-the-boss";
const REKSAI = "reksai-void-burrower";
const FIORA = "fiora-grand-duelist";
const ALL = TOURNAMENT_DECKS.map((deck) => deck.id);
const WITH_GEAR = ALL.filter((id) => !id.startsWith("nasus") && !id.startsWith("kennen"));
const WITH_MIND = ALL.filter((id) => id.startsWith("nasus") || id.startsWith("diana"));
const SPELL_HEAVY = ALL.filter((id) => /azir|nasus|irelia|diana|kennen/.test(id));

/** `copies("A", "B", 2)`: duas vezes sai A e entra B. */
const copies = (out: string, incoming: string, count = 1): SideboardSwap[] =>
  Array.from({ length: count }, () => ({ out, in: incoming }));

const plan = (
  deckId: string,
  id: string,
  opponents: readonly string[],
  ...swaps: SideboardSwap[][]
): PlanCandidate => ({ id, deckId, opponents, swaps: swaps.flat() });

export const PLAN_CANDIDATES: readonly PlanCandidate[] = [
  plan(
    KENNEN,
    "kill-gear",
    WITH_GEAR,
    copies("Edge of Night", "An Offer You Can't Refuse", 2),
    copies("Switcheroo", "An Offer You Can't Refuse"),
  ),
  plan(
    KENNEN,
    "control",
    ALL,
    copies("Ride The Wind", "Gust"),
    copies("Ride The Wind", "Vex - Apathetic"),
  ),
  plan(KENNEN, "counter", SPELL_HEAVY, copies("Switcheroo", "Abandon")),
  plan(
    KENNEN,
    "bodies",
    ALL,
    copies("Switcheroo", "Kha'Zix - Mutating Horror"),
    copies("Switcheroo", "Vex - Apathetic"),
    copies("Ride The Wind", "Ezreal - Prodigy"),
  ),
  plan(KENNEN, "reanimate", ALL, copies("Ride The Wind", "Soulgorger", 2)),
  plan(
    SETT,
    "kill-gear",
    WITH_GEAR,
    copies("Kinkou Initiate", "Stalwart Goatherd"),
    copies("Nidalee - Cat Form", "Stalwart Goatherd"),
  ),
  plan(
    SETT,
    "counter",
    ALL,
    copies("Kinkou Initiate", "Repulse"),
    copies("Nidalee - Cat Form", "Repulse"),
  ),
  plan(
    SETT,
    "removal",
    ALL,
    copies("Kinkou Initiate", "Rampage"),
    copies("Nidalee - Cat Form", "Vi - Peacekeeper"),
  ),
  plan(
    SETT,
    "bombs",
    ALL,
    copies("Kayle - Justified", "Mordekaiser - Dominating"),
    copies("Kayle - Justified", "Vi - Peacekeeper"),
  ),
  plan(
    SETT,
    "hand",
    WITH_MIND,
    copies("Kinkou Initiate", "Decree of Strength"),
    copies("Nidalee - Cat Form", "Decree of Strength"),
    copies("Ruin Runner", "Decree of Strength"),
  ),
  plan(
    REKSAI,
    "kill-gear",
    WITH_GEAR,
    copies("Lingering Animus", "Salvage"),
    copies("Blood Rush", "Salvage"),
  ),
  plan(
    REKSAI,
    "removal",
    ALL,
    copies("Lingering Animus", "Smite"),
    copies("Faithful Manufactor", "Smite"),
  ),
  plan(
    REKSAI,
    "bodies",
    ALL,
    copies("Lingering Animus", "Ferrous Forerunner"),
    copies("Faithful Manufactor", "Ferrous Forerunner"),
  ),
  plan(
    REKSAI,
    "tricks",
    ALL,
    copies("Blood Rush", "Imperial Decree"),
    copies("Salvage", "Against the Odds"),
  ),
  plan(
    REKSAI,
    "pressure",
    ALL,
    copies("Lingering Animus", "Pyke - Dockside Butcher"),
    copies("Mischievous Marai", "Long Sword"),
  ),
  plan(
    FIORA,
    "kill-gear",
    WITH_GEAR,
    copies("Portable Portal", "Salvage"),
    copies("Doran's Blade", "Salvage"),
  ),
  plan(
    FIORA,
    "defence",
    ALL,
    copies("Portable Portal", "Stalwart Goatherd"),
    copies("Akshan - Mischievous", "Stalwart Goatherd"),
  ),
  plan(
    FIORA,
    "counter",
    ALL,
    copies("Portable Portal", "Repulse"),
    copies("Doran's Blade", "Sabotage"),
  ),
  plan(
    FIORA,
    "bombs",
    ALL,
    copies("Portable Portal", "Elder Dragon"),
    copies("Akshan - Mischievous", "Rampage"),
  ),
  plan(
    FIORA,
    "hand",
    WITH_MIND,
    copies("Portable Portal", "Decree of Strength"),
    copies("Doran's Blade", "Decree of Strength"),
  ),
];

export interface SideboardJob {
  readonly deckId: string;
  readonly planId: string;
  readonly opponentDeckId: string;
  readonly stage: Stage;
  readonly player: MeasurePlayer;
  readonly pair: number;
  readonly seat: Seat;
}

export interface SideboardGame extends SideboardJob {
  readonly won: boolean | null;
}

export interface Matchup {
  readonly deckId: string;
  readonly opponentDeckId: string;
  readonly planId: string;
}

export interface Gain extends Matchup {
  /** Taxa de vitórias com o plano menos sem ele, nos mesmos jogos. */
  readonly gain: number;
  readonly games: number;
  /** Jogos em que o resultado mudou. */
  readonly changed: number;
  readonly standardError: number;
}

function deckById(id: string): TournamentDeck {
  const deck = findTournamentDeck(id);
  if (deck === undefined) throw new Error(`Unknown tournament deck "${id}"`);
  return deck;
}

export function findPlan(deckId: string, planId: string): PlanCandidate {
  const found = PLAN_CANDIDATES.find((entry) => entry.deckId === deckId && entry.id === planId);
  if (found === undefined) throw new Error(`Unknown plan "${deckId}/${planId}"`);
  return found;
}

/** O deck do jogo com a troca, cada carta que entra no lugar da que sai. */
export function sideboardedConfig(
  deck: TournamentDeck,
  swaps: readonly SideboardSwap[],
): DeckConfig {
  const legal = applySideboard(deck, swaps);
  if (!legal.ok) throw new Error(`${deck.id}: ${legal.reason}`);
  const config = tournamentDeckConfig(deck);
  const main = [...config.mainDeck];
  for (const swap of swaps) {
    const index = main.lastIndexOf(cardIdOf(swap.out));
    if (index < 0) throw new Error(`${deck.id}: ${swap.out} is not in the list to replace`);
    main[index] = cardIdOf(swap.in);
  }
  return { ...config, mainDeck: main };
}

export function sideboardSeed(stage: Stage, opponentDeckId: string, pair: number): number {
  return stableHash32(`persona-sideboard:${SIDEBOARD_SEED}:${stage}:${opponentDeckId}:${pair}`);
}

function plannerBot(deckId: string, config: DeckConfig, seed: number): Bot {
  const persona = PERSONAS.find((entry) => entry.tournamentDeckId === deckId)!;
  const brain = createPlannerBrain(persona, {
    matchId: `sideboard:${deckId}:${seed}`,
    profile: { ...catalogProfile(persona), errorRate: 0 },
    budget: TURN_PLANNER_BUDGETS.medium,
    ownDeck: config,
  });
  return { name: persona.id, choose: (input) => drainSearch(brain.search(input)) };
}

export function playSideboardGame(job: SideboardJob): SideboardGame {
  const own = deckById(job.deckId);
  const opponent = deckById(job.opponentDeckId);
  const seed = sideboardSeed(job.stage, job.opponentDeckId, job.pair);
  const mineConfig =
    job.planId === NO_PLAN
      ? tournamentDeckConfig(own)
      : sideboardedConfig(own, findPlan(job.deckId, job.planId).swaps);
  const theirConfig = tournamentDeckConfig(opponent);
  const first = job.seat === "p1";
  const config: GameConfigInput = {
    seed,
    mode: "duel",
    players: first ? { p1: mineConfig, p2: theirConfig } : { p1: theirConfig, p2: mineConfig },
    setup: "interactive",
  };
  const mine =
    job.player === "planner" ? plannerBot(job.deckId, mineConfig, seed) : createHeuristicBot();
  const theirs = createHeuristicBot();
  const match = playMatch(
    config,
    { ...tournamentDeckDefinitions(own), ...tournamentDeckDefinitions(opponent) },
    first ? { p1: mine, p2: theirs } : { p1: theirs, p2: mine },
    { maxSteps: MAX_STEPS, botSeed: seed },
  );
  return { ...job, won: match.finished ? match.winner === job.seat : null };
}

export function slotOf(job: SideboardJob): string {
  return [
    job.player,
    job.stage,
    job.deckId,
    job.planId,
    job.opponentDeckId,
    job.pair,
    job.seat,
  ].join("|");
}

function jobsFor(
  matchup: Matchup,
  stage: Stage,
  player: MeasurePlayer,
  from: number,
  to: number,
): SideboardJob[] {
  const jobs: SideboardJob[] = [];
  for (let pair = from; pair < to; pair += 1) {
    for (const seat of ["p1", "p2"] as const) {
      for (const planId of [NO_PLAN, matchup.planId]) {
        jobs.push({
          deckId: matchup.deckId,
          planId,
          opponentDeckId: matchup.opponentDeckId,
          stage,
          player,
          pair,
          seat,
        });
      }
    }
  }
  return jobs;
}

/** O jogo sem plano serve a todos os candidatos do confronto: entra uma vez. */
function unique(jobs: readonly SideboardJob[]): SideboardJob[] {
  return [...new Map(jobs.map((job) => [slotOf(job), job])).values()];
}

const CANDIDATE_MATCHUPS: readonly Matchup[] = PLAN_CANDIDATES.flatMap((candidate) =>
  candidate.opponents.map((opponentDeckId) => ({
    deckId: candidate.deckId,
    opponentDeckId,
    planId: candidate.id,
  })),
);

export function screenJobs(
  matchups: readonly Matchup[] = CANDIDATE_MATCHUPS,
  from = 0,
  to: number = HALF_SCREEN_PAIRS,
): SideboardJob[] {
  return unique(matchups.flatMap((matchup) => jobsFor(matchup, "pick", "heuristic", from, to)));
}

export function gainOf(
  games: ReadonlyMap<string, SideboardGame>,
  matchup: Matchup,
  stage: Stage,
  player: MeasurePlayer = "heuristic",
  pairs: number = Number.POSITIVE_INFINITY,
): Gain {
  const diffs: number[] = [];
  for (const game of games.values()) {
    if (
      game.stage !== stage ||
      game.player !== player ||
      game.deckId !== matchup.deckId ||
      game.opponentDeckId !== matchup.opponentDeckId ||
      game.planId !== matchup.planId ||
      game.pair >= pairs ||
      game.won === null
    ) {
      continue;
    }
    const base = games.get(slotOf({ ...game, planId: NO_PLAN }));
    if (base === undefined || base.won === null) continue;
    diffs.push(Number(game.won) - Number(base.won));
  }
  const n = diffs.length;
  const mean = n === 0 ? 0 : diffs.reduce((sum, d) => sum + d, 0) / n;
  const variance = n < 2 ? 0 : diffs.reduce((sum, d) => sum + (d - mean) ** 2, 0) / (n - 1);
  return {
    ...matchup,
    gain: mean,
    games: n,
    changed: diffs.filter((d) => d !== 0).length,
    standardError: n === 0 ? 0 : Math.sqrt(variance / n),
  };
}

/**
 * Os candidatos que passam à segunda metade: sai o confronto mais de 1 erro
 * padrão abaixo de não trocar e o pacote cujo IC95%, somado nos adversários,
 * fica inteiro abaixo de zero. Olha só a primeira metade.
 */
export function survivors(games: ReadonlyMap<string, SideboardGame>): Matchup[] {
  const half = CANDIDATE_MATCHUPS.map((matchup) =>
    gainOf(games, matchup, "pick", "heuristic", HALF_SCREEN_PAIRS),
  );
  const packageOf = (matchup: Matchup): string => `${matchup.deckId}|${matchup.planId}`;
  const sunk = new Set(
    [...new Set(half.map(packageOf))].filter((key) => {
      const cells = half.filter((gain) => packageOf(gain) === key && gain.games > 0);
      if (cells.length === 0) return false;
      const mean = cells.reduce((sum, gain) => sum + gain.gain, 0) / cells.length;
      const error =
        Math.sqrt(cells.reduce((sum, gain) => sum + gain.standardError ** 2, 0)) / cells.length;
      return mean + 1.96 * error < 0;
    }),
  );
  return CANDIDATE_MATCHUPS.filter((matchup, index) => {
    const gain = half[index]!;
    return !sunk.has(packageOf(matchup)) && !(gain.gain + gain.standardError < 0);
  });
}

/** O candidato de maior ganho na triagem, por confronto, entre os que sobraram. */
export function bestPerMatchup(games: ReadonlyMap<string, SideboardGame>): Gain[] {
  const best = new Map<string, Gain>();
  for (const matchup of survivors(games)) {
    const gain = gainOf(games, matchup, "pick", "heuristic", SCREEN_PAIRS);
    if (gain.games === 0) continue;
    const key = `${matchup.deckId}|${matchup.opponentDeckId}`;
    const current = best.get(key);
    if (current === undefined || gain.gain > current.gain) best.set(key, gain);
  }
  return [...best.values()];
}

/** Os confrontos que vão à confirmação, com o ganho em todos os pares da escolha. */
export function chosenPlans(games: ReadonlyMap<string, SideboardGame>): Gain[] {
  return bestPerMatchup(games)
    .filter((best) => best.gain > 0)
    .map((best) => gainOf(games, best, "pick"))
    .filter((gain) => gain.gain >= MIN_PICK_GAIN);
}

/**
 * O que o planejador confirma: os planos que ganharam na confirmação da
 * heurística, em pares novos. Os pares vêm primeiro: uma parcial já cobre todos.
 */
export function plannerJobs(
  games: ReadonlyMap<string, SideboardGame>,
  pairs: number = PLANNER_PAIRS,
): SideboardJob[] {
  const winners = sideboardReport(games).confirmed.filter((gain) => gain.gain > 0);
  return Array.from({ length: pairs }, (_, index) => CONFIRM_PAIRS + index).flatMap((pair) =>
    winners.flatMap((winner) => jobsFor(winner, "confirm", "planner", pair, pair + 1)),
  );
}

export interface SideboardReport {
  readonly player: MeasurePlayer;
  readonly confirmed: readonly (Gain & { readonly picked: number })[];
  /** Média dos ganhos de todos os escolhidos, na confirmação. */
  readonly setGain: number;
  readonly setError: number;
  /** A mesma soma dividida pelos 32 confrontos dos quatro decks. */
  readonly seriesGain: number;
}

export function sideboardReport(
  games: ReadonlyMap<string, SideboardGame>,
  player: MeasurePlayer = "heuristic",
): SideboardReport {
  const confirmed = chosenPlans(games)
    .map((pick) => ({ ...gainOf(games, pick, "confirm", player), picked: pick.gain }))
    .filter((gain) => gain.games > 0);
  const total = confirmed.reduce((sum, gain) => sum + gain.gain, 0);
  const error = Math.sqrt(confirmed.reduce((sum, gain) => sum + gain.standardError ** 2, 0));
  const count = confirmed.length;
  const matchups = new Set(PLAN_CANDIDATES.map((entry) => entry.deckId)).size * ALL.length;
  return {
    player,
    confirmed,
    setGain: count === 0 ? 0 : total / count,
    setError: count === 0 ? 0 : error / count,
    seriesGain: total / matchups,
  };
}

function readState(dir: string): Map<string, SideboardGame> {
  const games = new Map<string, SideboardGame>();
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".jsonl"))) {
    for (const line of readFileSync(path.join(dir, file), "utf8").split("\n")) {
      // Outro processo pode estar no meio de uma linha.
      try {
        const game = JSON.parse(line) as SideboardGame;
        games.set(slotOf(game), game);
      } catch {
        continue;
      }
    }
  }
  return games;
}

function main(): void {
  const { values } = parseArgs({
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      state: { type: "string" },
      stage: { type: "string" },
      shard: { type: "string" },
      player: { type: "string" },
      pairs: { type: "string" },
      report: { type: "boolean" },
      out: { type: "string" },
    },
  });
  if (values.state === undefined) throw new Error("--state=<dir> é obrigatório");
  mkdirSync(values.state, { recursive: true });
  const player = (values.player ?? "heuristic") as MeasurePlayer;
  const games = readState(values.state);

  if (values.report !== true) {
    const [index, count] = (values.shard ?? "0/1").split("/").map(Number);
    let jobs: SideboardJob[];
    if (values.stage === "screen1") {
      jobs = screenJobs();
    } else if (values.stage === "screen2") {
      jobs = screenJobs(survivors(games), HALF_SCREEN_PAIRS, SCREEN_PAIRS);
    } else if (values.stage === "deepen") {
      jobs = unique(
        bestPerMatchup(games)
          .filter((gain) => gain.gain > 0)
          .flatMap((gain) =>
            jobsFor(gain, "pick", "heuristic", SCREEN_PAIRS, SCREEN_PAIRS + DEEPEN_PAIRS),
          ),
      );
    } else if (values.stage === "confirm" && player === "planner") {
      jobs = plannerJobs(games, Number(values.pairs ?? PLANNER_PAIRS));
    } else if (values.stage === "confirm") {
      const pairs = Number(values.pairs ?? CONFIRM_PAIRS);
      jobs = unique(
        chosenPlans(games).flatMap((gain) => jobsFor(gain, "confirm", player, 0, pairs)),
      );
    } else {
      throw new Error("--stage é screen1, screen2, deepen ou confirm");
    }
    // A fatia sai da lista inteira, não do que falta: processos não se cruzam.
    const mine = jobs.filter((job, position) => position % count! === index!);
    const todo = mine.filter((job) => !games.has(slotOf(job)));
    const file = path.join(values.state, `games-${player}-${index}-of-${count}.jsonl`);
    appendFileSync(file, "\n");
    todo.forEach((job, position) => {
      const game = playSideboardGame(job);
      appendFileSync(file, `${JSON.stringify(game)}\n`);
      if ((position + 1) % (player === "planner" ? 8 : 250) === 0) {
        process.stderr.write(`${position + 1}/${todo.length}\n`);
      }
    });
    return;
  }

  const report = sideboardReport(games, player);
  if (values.out !== undefined) writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`);
  const points = (value: number): string => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}`;
  for (const row of report.confirmed) {
    console.log(
      `${row.deckId}\t${row.opponentDeckId}\t${row.planId}\tescolha ${points(row.picked)}\t` +
        `confirmação ${points(row.gain)} ±${(row.standardError * 196).toFixed(1)} (${row.games})`,
    );
  }
  console.log(
    `conjunto: ${report.confirmed.length} planos, média ${points(report.setGain)} ` +
      `±${(report.setError * 196).toFixed(1)}; nos 32 confrontos ${points(report.seriesGain)}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
