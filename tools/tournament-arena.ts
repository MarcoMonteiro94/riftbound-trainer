/**
 * Lote bot × bot dos decks de torneio (#1231): cada um dos 8 decks joga contra
 * os dois starters (Annie e Garen) e contra outros decks de torneio, em todos
 * os níveis de dificuldade. Mede decisões por jogada (com o mesmo relógio e o
 * mesmo teto dos níveis de busca do bot), confere que todo intent escolhido é
 * legal, conta vitórias contra os starters e lista cartas do Main Deck que o
 * bot nunca jogou no lote.
 *
 * Uso:
 *   pnpm ai:tournament
 *   pnpm ai:tournament -- --levels=facil,normal --games=2
 *   pnpm ai:tournament -- --levels=mestre --json
 *   pnpm ai:tournament -- --levels=mestre-classic  (o Master anterior à #1500)
 *   pnpm ai:tournament -- --levels=normal --games=13 --outcomes --matchups=starters
 *
 * `--outcomes` includes each match (seed, decks, seats, winner) in the JSON so
 * two versions can be compared on the same seeds; `--matchups=starters` skips
 * the tournament-vs-tournament matches.
 */

import { parseArgs } from "node:util";
import { performance } from "node:perf_hooks";
import {
  BOT_LEVELS,
  CLASSIC_MASTER,
  LEVEL_TIME_BUDGETS,
  PRACTICE_MASTER,
  botInput,
  botRng,
  createArenaBot,
  isArenaLevel,
  poolFromConfig,
  type ArenaLevel,
  type Bot,
} from "@/lib/sim/ai";
import {
  STARTER_DECKS,
  TOURNAMENT_DECKS,
  starterDeckConfig,
  starterDefinitions,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type TournamentDeck,
} from "@/lib/sim/cards";
import {
  applyIntent,
  createGame,
  DEFAULT_RULES,
  legalIntents,
  SEATS,
  type CardDefinitionMap,
  type CardInstanceId,
  type GameConfigInput,
  type GameState,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";

const MAX_STEPS = 2_000;
const TRUSTED = { trusted: true } as const;
const HARD_DECISION_LIMIT_MS = 5_000;

const args = process.argv.slice(2);
const { values } = parseArgs({
  args: args[0] === "--" ? args.slice(1) : args,
  options: {
    levels: { type: "string", default: BOT_LEVELS.join(",") },
    games: { type: "string", default: "2" },
    seed: { type: "string", default: "1" },
    json: { type: "boolean", default: false },
    outcomes: { type: "boolean", default: false },
    matchups: { type: "string", default: "all" },
  },
});
const levels = values.levels.split(",").map((value) => value.trim()) as ArenaLevel[];
if (levels.some((level) => !isArenaLevel(level))) {
  throw new Error(`Unknown level. Known: ${[...BOT_LEVELS, CLASSIC_MASTER].join(", ")}`);
}
const gamesPerStarter = Number(values.games);
const baseSeed = Number(values.seed);
if (!Number.isInteger(gamesPerStarter) || gamesPerStarter < 1) {
  throw new Error("--games must be a positive integer.");
}
if (!Number.isInteger(baseSeed)) throw new Error("--seed must be an integer.");
if (values.matchups !== "all" && values.matchups !== "starters") {
  throw new Error("--matchups must be all or starters.");
}
const includeTournamentMatches = values.matchups === "all";

function pairKey(intent: IntentInput): string {
  return JSON.stringify(intent);
}

interface PlayStats {
  readonly times: number[];
  readonly played: Map<string, number>;
  illegal: string | null;
  error: string | null;
  finished: boolean;
  winner: Seat | null;
  steps: number;
  turns: number;
}

function actingSeat(state: GameState, legal: Record<Seat, IntentInput[]>): Seat {
  const acting = SEATS.filter((seat) => legal[seat].some((intent) => intent.type !== "concede"));
  if (
    acting.length === 2 &&
    (state.turn.phase === "battlefield" || state.turn.phase === "mulligan")
  ) {
    return acting[0]!;
  }
  if (acting.length !== 1) throw new Error(`expected one seat, got [${acting.join(", ")}]`);
  return acting[0]!;
}

function timedBot(bot: Bot, times: number[]): Bot {
  return {
    name: bot.name,
    choose(input) {
      const started = performance.now();
      const intent = bot.choose(input);
      times.push(performance.now() - started);
      return intent;
    },
  };
}

function makeBot(
  level: ArenaLevel,
  seed: number,
  config: GameConfigInput,
  defs: CardDefinitionMap,
  times: number[],
): Bot {
  const options =
    level === "facil" || level === "normal"
      ? {}
      : { pool: poolFromConfig(config), defs, now: () => performance.now() };
  return timedBot(createArenaBot(level, seed, options), times);
}

function runMatch(
  level: ArenaLevel,
  config: GameConfigInput,
  defs: CardDefinitionMap,
  seed: number,
): PlayStats {
  const times: number[] = [];
  const bots = {
    p1: makeBot(level, seed, config, defs, times),
    p2: makeBot(level, seed + 1, config, defs, times),
  };
  const played = new Map<string, number>();
  let state = createGame(config, defs, DEFAULT_RULES);
  const log: IntentInput[] = [];
  while (state.status.kind !== "finished" && log.length < MAX_STEPS) {
    const legal = {
      p1: legalIntents(state, "p1", defs, DEFAULT_RULES, TRUSTED),
      p2: legalIntents(state, "p2", defs, DEFAULT_RULES, TRUSTED),
    };
    let seat: Seat;
    try {
      seat = actingSeat(state, legal);
    } catch (error) {
      return {
        times,
        played,
        illegal: null,
        error: error instanceof Error ? error.message : String(error),
        finished: false,
        winner: null,
        steps: log.length,
        turns: state.turn.number,
      };
    }
    const intent = bots[seat].choose(
      botInput(state, seat, defs, {
        rng: botRng(seed, seat, state.seq),
        rules: DEFAULT_RULES,
        legal: legal[seat],
      }),
    );
    const legalKeys = new Set(legal[seat].map(pairKey));
    if (intent.seat !== seat || !legalKeys.has(pairKey(intent))) {
      return {
        times,
        played,
        illegal: JSON.stringify(intent),
        error: null,
        finished: false,
        winner: null,
        steps: log.length,
        turns: state.turn.number,
      };
    }
    if (intent.type === "playCard") {
      const card = state.cards[intent.cardId as CardInstanceId];
      const name = card === undefined ? undefined : defs[card.defId]?.name;
      if (name !== undefined) played.set(name, (played.get(name) ?? 0) + 1);
    }
    try {
      state = applyIntent(state, intent, defs, DEFAULT_RULES, TRUSTED).state;
    } catch (error) {
      return {
        times,
        played,
        illegal: null,
        error: error instanceof Error ? error.message : String(error),
        finished: false,
        winner: null,
        steps: log.length,
        turns: state.turn.number,
      };
    }
    log.push(intent);
  }
  const status = state.status;
  return {
    times,
    played,
    illegal: null,
    error: null,
    finished: status.kind === "finished",
    winner: status.kind === "finished" ? status.winner : null,
    steps: log.length,
    turns: state.turn.number,
  };
}

interface DeckResult {
  deck: TournamentDeck;
  wins: number;
  losses: number;
  draws: number;
  vs: Record<"annie" | "garen", { wins: number; games: number }>;
  games: number;
  stalled: number;
  illegal: number;
  errors: string[];
}

interface MatchOutcome {
  readonly seed: number;
  readonly kind: "starter" | "tournament";
  readonly deckId: string;
  readonly opponentId: string;
  readonly deckSeat: Seat;
  readonly winner: Seat | null;
  readonly winnerIsDeck: boolean;
  readonly finished: boolean;
  readonly steps: number;
  readonly turns: number;
  readonly illegal: boolean;
  readonly error: string | null;
}

interface LevelResult {
  level: ArenaLevel;
  decks: DeckResult[];
  tournamentWins: number;
  tournamentGames: number;
  stalled: number;
  illegal: number;
  errors: number;
  times: number[];
  played: Map<string, number>;
  matches: number;
  outcomes: MatchOutcome[];
}

function starterConfigFor(id: "annie" | "garen") {
  const deck = STARTER_DECKS.find((candidate) => candidate.id === id)!;
  return { deck, config: starterDeckConfig(deck) };
}

const starterDefs = starterDefinitions();
const starterConfigs = {
  annie: starterConfigFor("annie"),
  garen: starterConfigFor("garen"),
} as const;

function tournamentMatchConfig(
  first: TournamentDeck,
  secondConfig: ReturnType<typeof starterDeckConfig>,
  seed: number,
  firstSeat: Seat,
): { config: GameConfigInput; defs: CardDefinitionMap } {
  const firstConfig = tournamentDeckConfig(first);
  const players =
    firstSeat === "p1"
      ? { p1: firstConfig, p2: secondConfig }
      : { p1: secondConfig, p2: firstConfig };
  const defs: CardDefinitionMap = { ...starterDefs, ...tournamentDeckDefinitions(first) };
  return { config: { seed, mode: "duel", players }, defs };
}

function runLevel(level: ArenaLevel, seedOffset: number): LevelResult {
  const results: DeckResult[] = TOURNAMENT_DECKS.map((deck) => ({
    deck,
    wins: 0,
    losses: 0,
    draws: 0,
    vs: { annie: { wins: 0, games: 0 }, garen: { wins: 0, games: 0 } },
    games: 0,
    stalled: 0,
    illegal: 0,
    errors: [],
  }));
  const times: number[] = [];
  const played = new Map<string, number>();
  let tournamentWins = 0;
  let tournamentGames = 0;
  let stalled = 0;
  let illegal = 0;
  let errors = 0;
  let matches = 0;
  let matchSeed = baseSeed + seedOffset;
  const outcomes: MatchOutcome[] = [];
  const record = (
    outcome: Omit<MatchOutcome, "winnerIsDeck"> & {
      readonly deckSeat: Seat | null;
    },
  ) => {
    outcomes.push({
      ...outcome,
      winnerIsDeck: outcome.deckSeat !== null && outcome.winner === outcome.deckSeat,
    });
  };

  const absorb = (result: PlayStats) => {
    times.push(...result.times);
    for (const [name, count] of result.played) played.set(name, (played.get(name) ?? 0) + count);
    if (!result.finished) stalled += 1;
    if (result.illegal !== null) illegal += 1;
    if (result.error !== null) {
      errors += 1;
      if (result.error !== "") console.error(`[${level}] error: ${result.error}`);
    }
  };

  for (const [index, deck] of TOURNAMENT_DECKS.entries()) {
    const result = results[index]!;
    for (const starterId of ["annie", "garen"] as const) {
      const starter = starterConfigs[starterId];
      for (let game = 0; game < gamesPerStarter; game++) {
        const seed = matchSeed++;
        const deckSeat: Seat = game % 2 === 0 ? "p1" : "p2";
        const { config, defs } = tournamentMatchConfig(deck, starter.config, seed, deckSeat);
        const stats = runMatch(level, config, defs, seed);
        matches += 1;
        absorb(stats);
        result.games += 1;
        result.vs[starterId]!.games += 1;
        tournamentGames += 1;
        if (stats.winner === deckSeat) {
          result.wins += 1;
          result.vs[starterId]!.wins += 1;
          tournamentWins += 1;
        } else if (stats.winner === null) {
          result.draws += 1;
        } else {
          result.losses += 1;
        }
        if (!stats.finished) result.stalled += 1;
        if (stats.illegal !== null) result.illegal += 1;
        if (stats.error !== null) result.errors.push(stats.error);
        record({
          seed,
          kind: "starter",
          deckId: deck.id,
          opponentId: starterId,
          deckSeat,
          winner: stats.winner,
          finished: stats.finished,
          steps: stats.steps,
          turns: stats.turns,
          illegal: stats.illegal !== null,
          error: stats.error,
        });
      }
    }
  }

  // Tournament decks against each other (cycle pairs: every deck plays twice at this size).
  const count = TOURNAMENT_DECKS.length;
  for (let i = 0; includeTournamentMatches && i < count; i++) {
    const first = TOURNAMENT_DECKS[i]!;
    const second = TOURNAMENT_DECKS[(i + 1) % count]!;
    const seed = matchSeed++;
    const firstConfig = tournamentDeckConfig(first);
    const secondConfig = tournamentDeckConfig(second);
    const defs: CardDefinitionMap = {
      ...tournamentDeckDefinitions(first),
      ...tournamentDeckDefinitions(second),
    };
    const config: GameConfigInput = {
      seed,
      mode: "duel",
      players: { p1: firstConfig, p2: secondConfig },
    };
    const stats = runMatch(level, config, defs, seed);
    matches += 1;
    absorb(stats);
    if (stats.winner === "p1") results[i]!.wins += 1;
    else if (stats.winner === "p2") results[(i + 1) % count]!.wins += 1;
    record({
      seed,
      kind: "tournament",
      deckId: first.id,
      opponentId: second.id,
      deckSeat: "p1",
      winner: stats.winner,
      finished: stats.finished,
      steps: stats.steps,
      turns: stats.turns,
      illegal: stats.illegal !== null,
      error: stats.error,
    });
  }

  return {
    level,
    decks: results,
    tournamentWins,
    tournamentGames,
    stalled,
    illegal,
    errors,
    times,
    played,
    matches,
    outcomes,
  };
}

function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1);
  return sorted[Math.max(0, index)] ?? 0;
}

const started = performance.now();
const results: LevelResult[] = [];
for (const [index, level] of levels.entries()) {
  const result = runLevel(level, index * 10_000);
  results.push(result);
}
const elapsedMs = performance.now() - started;

const neverPlayed: { name: string; decks: string[] }[] = (() => {
  const counts = new Map<string, number>();
  const owners = new Map<string, string[]>();
  for (const deck of TOURNAMENT_DECKS) {
    for (const name of [deck.champion, ...deck.mainDeck.map((entry) => entry.name)]) {
      counts.set(name, 0);
      const listed = owners.get(name) ?? [];
      listed.push(deck.id);
      owners.set(name, listed);
    }
  }
  for (const result of results) {
    for (const [name, count] of result.played) counts.set(name, (counts.get(name) ?? 0) + count);
  }
  return [...counts]
    .filter(([, count]) => count === 0)
    .map(([name]) => ({ name, decks: owners.get(name) ?? [] }))
    .sort((a, b) => a.name.localeCompare(b.name));
})();

const report = {
  levels: results.map((result) => ({
    level: result.level,
    matches: result.matches,
    stalled: result.stalled,
    illegal: result.illegal,
    errors: result.errors,
    winRateVsStarters:
      result.tournamentGames === 0 ? 0 : result.tournamentWins / result.tournamentGames,
    winsVsStarters: result.tournamentWins,
    gamesVsStarters: result.tournamentGames,
    decisions: result.times.length,
    p50Ms: quantile(result.times, 0.5),
    p95Ms: quantile(result.times, 0.95),
    maxMs: quantile(result.times, 1),
    timeBudgetMs:
      result.level === "mestre"
        ? PRACTICE_MASTER.timeLimitMs
        : ((LEVEL_TIME_BUDGETS as Partial<Record<ArenaLevel, number>>)[
            result.level === CLASSIC_MASTER ? "mestre" : result.level
          ] ?? null),
    overHardLimit: result.times.filter((ms) => ms >= HARD_DECISION_LIMIT_MS).length,
    ...(values.outcomes ? { outcomes: result.outcomes } : {}),
    decks: result.decks.map((deck) => ({
      id: deck.deck.id,
      legend: deck.deck.legend,
      winsVsStarters: deck.vs.annie.wins + deck.vs.garen.wins,
      gamesVsStarters: deck.vs.annie.games + deck.vs.garen.games,
      annie: deck.vs.annie,
      garen: deck.vs.garen,
    })),
  })),
  neverPlayed,
  elapsedMs,
};

if (values.json) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Tournament bot x bot: ${results.length} level(s), ${elapsedMs / 1000}s`);
  for (const result of results) {
    const p95 = quantile(result.times, 0.95);
    const max = quantile(result.times, 1);
    console.log(`\n## ${result.level}`);
    console.log(
      `matches ${result.matches}; stalled ${result.stalled}; illegal ${result.illegal}; errors ${result.errors}; decisions ${result.times.length}; p50 ${quantile(result.times, 0.5).toFixed(1)} ms; p95 ${p95.toFixed(1)} ms; max ${max.toFixed(1)} ms; hard-limit hits ${result.times.filter((ms) => ms >= HARD_DECISION_LIMIT_MS).length}`,
    );
    console.log(
      `vs starters: ${result.tournamentWins}/${result.tournamentGames} (${((result.tournamentWins / Math.max(1, result.tournamentGames)) * 100).toFixed(1)}%)`,
    );
    console.log("| Deck | vs Annie | vs Garen | vs starters |");
    console.log("| --- | --- | --- | --- |");
    for (const deck of result.decks) {
      const total = deck.vs.annie.wins + deck.vs.garen.wins;
      const games = deck.vs.annie.games + deck.vs.garen.games;
      console.log(
        `| ${deck.deck.name} | ${deck.vs.annie.wins}/${deck.vs.annie.games} | ${deck.vs.garen.wins}/${deck.vs.garen.games} | ${total}/${games} |`,
      );
    }
  }
  console.log(`\nCards never played by any bot (${neverPlayed.length}):`);
  for (const entry of neverPlayed) console.log(`- ${entry.name} (${entry.decks.join(", ")})`);
}
