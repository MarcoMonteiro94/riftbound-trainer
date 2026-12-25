/**
 * Régua de evolução das personas (#1365, parte 1 da #1319): cada versão de
 * persona joga a mesma bateria contra os quatro bots fixos, com as mesmas
 * seeds, os mesmos decks e os lados trocados.
 *
 * - A partida `(deck do bot, par, assento)` tem a mesma seed para toda persona,
 *   versão, jogador e bot. A persona joga o deck da versão dela; o bot joga os
 *   decks de torneio em rodízio.
 * - `rulerVersion` é a impressão digital do comportamento dos quatro bots, dos
 *   decks e das seeds. Se um bot mudar, a série recomeça.
 * - Os bots buscam sem relógio (orçamento só por iterações), então a mesma
 *   partida dá sempre o mesmo resultado. No app, `Hard`/`Master` ainda têm um
 *   teto de tempo por jogada; aqui não.
 *
 * Fora do servidor online: sem rede, React, DB ou relógio. Nada aqui muda os
 * bots.
 */

import { createHash } from "node:crypto";
import {
  BOT_LEVELS,
  createBot,
  DEFAULT_HEURISTIC_WEIGHTS,
  LEVEL_BUDGETS,
  LEVEL_NOISE,
  LEVEL_ROLLOUT_DEPTH,
  playMatch,
  poolFromConfig,
  type Bot,
  type BotLevel,
  type CreateBotOptions,
} from "@/lib/sim/ai";
import { EASY_NOISE, EASY_WEIGHTS } from "@/lib/sim/ai/levels";
import {
  findTournamentDeck,
  TOURNAMENT_DECKS,
  tournamentDeckConfig,
  tournamentDeckDefinitions,
  type TournamentDeck,
} from "@/lib/sim/cards";
import type { CardDefinitionMap, GameConfigInput, Seat } from "@/lib/sim/engine";
import { heuristicPersonaPlayer, stableHash32 } from "./behavior";
import type { Persona } from "./catalog";
import { playPersonaFastMatch } from "./fast";
import { wilsonInterval, type Interval } from "./learning";
import {
  openPersonaBrain,
  PERSONA_PLANNER_BUDGET,
  plannerPersonaPlayer,
  type PersonaPlayer,
} from "./planner-player";
import { PRACTICE_GAMES, personaErrorRate } from "./practice";
import type { PersonaVersion } from "./versions";

export const RULER_SEED = 1365;
/** Partidas por persona e bot = 8 decks × pares × 2 assentos. */
export const RULER_DEFAULT_PAIRS = 4;
export const RULER_MAX_STEPS = 2_000;
/**
 * Decks dos bots, em ordem fixa: os 8 de quando a régua nasceu. A Vex (#1524)
 * fica de fora para o histórico das medições continuar comparável e completo.
 */
export const RULER_DECKS: readonly TournamentDeck[] = TOURNAMENT_DECKS.filter(
  (deck) => deck.id !== "vex-gloomist",
);

export const RULER_PLAYERS = ["heuristic", "planner"] as const;
export type RulerPlayerName = (typeof RULER_PLAYERS)[number];

const PLAYERS: Readonly<Record<RulerPlayerName, PersonaPlayer>> = {
  heuristic: heuristicPersonaPlayer,
  planner: plannerPersonaPlayer,
};

export type RulerBotFactory = (level: BotLevel, seed: number, options: CreateBotOptions) => Bot;

function other(seat: Seat): Seat {
  return seat === "p1" ? "p2" : "p1";
}

function deckById(id: string): TournamentDeck {
  const deck = findTournamentDeck(id);
  if (deck === undefined) throw new Error(`Unknown tournament deck "${id}"`);
  return deck;
}

function matchSetup(
  p1: TournamentDeck,
  p2: TournamentDeck,
  seed: number,
): { readonly config: GameConfigInput; readonly defs: CardDefinitionMap } {
  return {
    config: {
      seed,
      mode: "duel",
      players: { p1: tournamentDeckConfig(p1), p2: tournamentDeckConfig(p2) },
      setup: "interactive",
    },
    defs: { ...tournamentDeckDefinitions(p1), ...tournamentDeckDefinitions(p2) },
  };
}

/** O bot fixo do nível, como no "Play vs Bot" (pool público), mas sem relógio. */
function rulerBot(
  factory: RulerBotFactory,
  level: BotLevel,
  seed: number,
  setup: ReturnType<typeof matchSetup>,
): Bot {
  return factory(level, seed, { pool: poolFromConfig(setup.config), defs: setup.defs });
}

export interface RulerVersionOptions {
  readonly seed?: number;
  readonly botFactory?: RulerBotFactory;
  /** Partidas de sondagem por bot. */
  readonly probes?: number;
  /** Jogadas por sondagem. */
  readonly probeSteps?: number;
}

/** Sondagens por bot (2 decks cada) e jogadas por sondagem. */
export const RULER_PROBES = 4;
export const RULER_PROBE_STEPS = 150;

export interface RulerFingerprints {
  /** Impressão combinada (a mesma de `rulerVersion`). */
  readonly version: string;
  /** Uma impressão por bot do nível fixo. */
  readonly bots: Readonly<Record<BotLevel, string>>;
  /** Deck de torneio com as definições das cartas. */
  readonly decks: string;
  /** Seed base, teto de jogadas e sondagens. */
  readonly seeds: string;
}

/**
 * Impressão digital da régua: os parâmetros dos níveis, as jogadas de partidas
 * fixas de cada bot contra ele mesmo (o comportamento, não o texto do código),
 * os decks de torneio com as definições das cartas, a seed base e o teto de
 * jogadas. Uma mudança que só apareça depois de `probeSteps` jogadas e não
 * mexa nos parâmetros passa despercebida.
 *
 * `rulerFingerprints` roda as sondagens uma vez e devolve a impressão
 * combinada e as partes (por bot, decks e seeds) para a leitura dizer qual bot
 * mudou. `rulerVersion` é o mesmo valor de sempre.
 */
export function rulerFingerprints(options: RulerVersionOptions = {}): RulerFingerprints {
  const seed = options.seed ?? RULER_SEED;
  const factory = options.botFactory ?? createBot;
  const probes = options.probes ?? RULER_PROBES;
  const probeSteps = options.probeSteps ?? RULER_PROBE_STEPS;
  const header = JSON.stringify({ format: 1, seed, maxSteps: RULER_MAX_STEPS, probes, probeSteps });
  const constants = JSON.stringify([
    LEVEL_NOISE,
    LEVEL_BUDGETS,
    LEVEL_ROLLOUT_DEPTH,
    EASY_NOISE,
    EASY_WEIGHTS,
    DEFAULT_HEURISTIC_WEIGHTS,
  ]);
  const hash = createHash("sha256");
  const seedsHash = createHash("sha256");
  const decksHash = createHash("sha256");
  hash.update(header);
  seedsHash.update(header);
  hash.update(constants);
  for (const deck of RULER_DECKS) {
    const encoded = JSON.stringify([tournamentDeckConfig(deck), tournamentDeckDefinitions(deck)]);
    hash.update(encoded);
    decksHash.update(encoded);
  }
  const botLogs = new Map<BotLevel, unknown[]>();
  for (const level of BOT_LEVELS) {
    const logs: unknown[] = [];
    for (let probe = 0; probe < probes; probe += 1) {
      const p1 = RULER_DECKS[(probe * 2) % RULER_DECKS.length]!;
      const p2 = RULER_DECKS[(probe * 2 + 1) % RULER_DECKS.length]!;
      const probeSeed = stableHash32(`ruler-probe:${seed}:${probe}`);
      const setup = matchSetup(p1, p2, probeSeed);
      const bots = {
        p1: rulerBot(factory, level, probeSeed, setup),
        p2: rulerBot(factory, level, probeSeed + 1, setup),
      };
      const match = playMatch(setup.config, setup.defs, bots, {
        maxSteps: probeSteps,
        botSeed: probeSeed,
      });
      const entry: [BotLevel, number, typeof match.log] = [level, probe, match.log];
      logs.push(entry);
      hash.update(JSON.stringify(entry));
    }
    botLogs.set(level, logs);
  }
  const bots = Object.fromEntries(
    BOT_LEVELS.map((level) => {
      const botHash = createHash("sha256");
      const budgets = LEVEL_BUDGETS as Readonly<Partial<Record<BotLevel, number>>>;
      const depths = LEVEL_ROLLOUT_DEPTH as Readonly<Partial<Record<BotLevel, number>>>;
      const params = [
        level,
        LEVEL_NOISE[level],
        budgets[level],
        depths[level],
        level === "facil" ? [EASY_NOISE, EASY_WEIGHTS] : null,
        DEFAULT_HEURISTIC_WEIGHTS,
      ];
      botHash.update(JSON.stringify(params));
      for (const entry of botLogs.get(level) ?? []) botHash.update(JSON.stringify(entry));
      return [level, `b-${botHash.digest("hex").slice(0, 16)}`];
    }),
  ) as Record<BotLevel, string>;
  return {
    version: `r1-${hash.digest("hex").slice(0, 16)}`,
    bots,
    decks: `d-${decksHash.digest("hex").slice(0, 16)}`,
    seeds: `s-${seedsHash.digest("hex").slice(0, 16)}`,
  };
}

/** Versão da régua: impressão combinada dos bots, decks e seeds. */
export function rulerVersion(options: RulerVersionOptions = {}): string {
  return rulerFingerprints(options).version;
}

export interface RulerRoundInput {
  readonly rulerVersion: string;
  readonly seed?: number;
  readonly pairs: number;
  readonly player: RulerPlayerName;
  readonly budget?: number;
  readonly levels?: readonly BotLevel[];
  /** Personas e versões medidas na rodada (a lista entra ordenada no id). */
  readonly personas?: readonly { readonly personaId: string; readonly version: number }[];
}

/**
 * Id determinístico de uma rodada de medição: repetir o mesmo relatório grava
 * o mesmo id; outro recorte (pares, jogador, níveis, orçamento ou a lista de
 * persona@versão) dá outro. Medir de novo semanas depois com a mesma régua e
 * personas em versões novas gera um id novo, então a curva do grupo não perde
 * as rodadas antigas.
 */
export function measurementRoundId(input: RulerRoundInput): string {
  const levels = BOT_LEVELS.filter((level) => (input.levels ?? BOT_LEVELS).includes(level));
  const personas = (input.personas ?? [])
    .map((persona) => `${persona.personaId}@${persona.version}`)
    .sort()
    .join(",");
  const body = JSON.stringify({
    format: 2,
    rulerVersion: input.rulerVersion,
    seed: input.seed ?? RULER_SEED,
    pairs: input.pairs,
    player: input.player,
    budget: input.player === "planner" ? (input.budget ?? null) : null,
    levels,
    personas,
  });
  return `m-${createHash("sha256").update(body).digest("hex").slice(0, 16)}`;
}

/** A persona como a régua a mede: uma versão com um jogador. */
export interface RulerSubject {
  readonly persona: Persona;
  readonly version: PersonaVersion;
  readonly player: RulerPlayerName;
  readonly budget?: number;
}

export interface RulerGameSpec extends RulerSubject {
  readonly rulerVersion: string;
  readonly seed: number;
  readonly level: BotLevel;
  /** Deck do bot (índice em `RULER_DECKS`). */
  readonly deckIndex: number;
  readonly pair: number;
  readonly personaSeat: Seat;
}

export interface RulerGameResult {
  /** `null`: a partida não terminou (conta como derrota da persona). */
  readonly won: boolean | null;
  readonly turns: number;
  readonly points: number;
  readonly botPoints: number;
  readonly error: string | null;
}

export interface RulerBatteryOptions {
  readonly rulerVersion: string;
  readonly seed?: number;
  readonly pairs?: number;
  readonly levels?: readonly BotLevel[];
}

/**
 * A bateria de uma persona. A ordem é prefixo: menos pares é o começo da
 * bateria maior.
 */
export function rulerBattery(subject: RulerSubject, options: RulerBatteryOptions): RulerGameSpec[] {
  const pairs = options.pairs ?? RULER_DEFAULT_PAIRS;
  const specs: RulerGameSpec[] = [];
  for (let pair = 0; pair < pairs; pair += 1) {
    for (let deckIndex = 0; deckIndex < RULER_DECKS.length; deckIndex += 1) {
      for (const level of options.levels ?? BOT_LEVELS) {
        for (const personaSeat of ["p1", "p2"] as const) {
          specs.push({
            ...subject,
            rulerVersion: options.rulerVersion,
            seed: options.seed ?? RULER_SEED,
            level,
            deckIndex,
            pair,
            personaSeat,
          });
        }
      }
    }
  }
  return specs;
}

/** Chave de retomada: tudo o que muda o resultado da partida. */
export function rulerGameKey(spec: RulerGameSpec): string {
  const { persona, version } = spec;
  return [
    spec.rulerVersion,
    spec.seed,
    persona.id,
    version.version,
    version.deckId,
    spec.player,
    spec.player === "planner" ? (spec.budget ?? PERSONA_PLANNER_BUDGET) : "-",
    stableHash32(JSON.stringify([persona.skill, persona.style, version.weights])).toString(16),
    spec.level,
    spec.deckIndex,
    spec.pair,
    spec.personaSeat,
  ].join("|");
}

/** O bot sentado na mesa do modo rápido: só o nome importa, ele não desiste. */
function botSeat(persona: Persona, deckId: string): Persona {
  return { ...persona, id: "ruler-bot", tournamentDeckId: deckId, surrenderChance: 0 };
}

/** Uma partida da bateria: a persona (só com a projeção dela) contra o bot. */
export function playRulerGame(
  spec: RulerGameSpec,
  botFactory: RulerBotFactory = createBot,
): RulerGameResult {
  const botDeck = RULER_DECKS[spec.deckIndex]!;
  const seat = spec.personaSeat;
  // A mesma seed (e o mesmo id) para toda persona, versão, jogador e bot.
  const id = `ruler:${spec.seed}:${botDeck.id}:${spec.pair}`;
  const rival = botSeat(spec.persona, botDeck.id);
  const bySeat = <T>(mine: T, theirs: T): Record<Seat, T> =>
    seat === "p1" ? { p1: mine, p2: theirs } : { p1: theirs, p2: mine };
  const deckIds = bySeat(spec.version.deckId, botDeck.id);
  const matchSeed = stableHash32(id);
  const botSetup = matchSetup(deckById(deckIds.p1), deckById(deckIds.p2), matchSeed);
  // Um jogador para a mesa: o da persona no assento dela, o bot fixo no outro.
  const table: PersonaPlayer = {
    name: "ruler",
    choose: (input, persona) => PLAYERS[spec.player].choose(input, persona),
    open(persona, context) {
      if (persona !== rival) return openPersonaBrain(PLAYERS[spec.player], persona, context);
      const bot = rulerBot(botFactory, spec.level, stableHash32(`bot:${id}`), botSetup);
      return {
        *search(input) {
          return bot.choose(input);
        },
      };
    },
  };
  const profile = {
    version: spec.version.version,
    weights: spec.version.weights,
    errorRate: personaErrorRate(spec.persona, PRACTICE_GAMES),
  };
  const match = playPersonaFastMatch({
    ...bySeat(spec.persona, rival),
    matchId: `${id}:${spec.level}:${seat}`,
    seed: matchSeed,
    deckIds,
    profiles: bySeat(profile, profile),
    player: table,
    maxSteps: RULER_MAX_STEPS,
    ...(spec.budget === undefined ? {} : { budget: spec.budget }),
  });
  return {
    won: match.finished ? match.winner === seat : null,
    turns: match.turns,
    points: match.state.players[seat].points,
    botPoints: match.state.players[other(seat)].points,
    error: match.error,
  };
}

export interface RulerPlayed {
  readonly spec: RulerGameSpec;
  readonly result: RulerGameResult;
}

export interface RulerDeckResult {
  /** Índice do deck do bot em `RULER_DECKS`. */
  readonly deckIndex: number;
  readonly games: number;
  readonly wins: number;
}

export interface RulerPairedDifference extends RulerDifference {
  /** Versão anterior comparável da mesma persona. */
  readonly version: number;
}

export interface RulerRow {
  readonly rulerVersion: string;
  readonly personaId: string;
  readonly personaVersion: number;
  readonly deckId: string;
  readonly player: RulerPlayerName;
  readonly level: BotLevel;
  readonly games: number;
  readonly wins: number;
  readonly unfinished: number;
  /** Decks dos bots que entraram (índices em `RULER_DECKS`). */
  readonly botDecks: readonly number[];
  /** Resultado por deck do bot (a média do grupo pesa cada deck igual). */
  readonly deckResults: readonly RulerDeckResult[];
  readonly winRate: number;
  readonly interval: Interval;
  readonly avgTurns: number;
  readonly avgPoints: number;
  readonly avgBotPoints: number;
  /** Comparação pareada com a versão anterior, quando comparável. */
  readonly paired: RulerPairedDifference | null;
  /** Versão anterior de onde a medição foi herdada (só pesos na heurística). */
  readonly inheritedFromVersion: number | null;
  /** Pesos não mudam jogada com a heurística: a medição herdada não tem efeito no jogo. */
  readonly noEffectOnPlay: boolean;
}

export interface RulerGroupDeckResult extends RulerDeckResult {
  readonly winRate: number;
}

export interface RulerGroupRow {
  readonly player: RulerPlayerName;
  readonly level: BotLevel;
  readonly personas: number;
  /** Quantos dos decks dos bots entraram: menos que todos enviesa a média. */
  readonly decks: number;
  readonly games: number;
  readonly wins: number;
  readonly winRate: number;
  readonly interval: Interval;
  /** Metade da largura do IC95%. */
  readonly margin: number;
  /** Resultado somado por deck do bot, com cada deck pesando igual. */
  readonly deckResults: readonly RulerGroupDeckResult[];
  /** Média das taxas por deck do bot (cada deck pesa igual). */
  readonly deckWinRate: number;
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group === undefined) groups.set(id, [item]);
    else group.push(item);
  }
  return [...groups.values()];
}

function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Uma linha por persona, versão, jogador e bot. */
export function summarizeRuler(played: readonly RulerPlayed[]): RulerRow[] {
  return groupBy(played, ({ spec }) =>
    [spec.rulerVersion, spec.persona.id, spec.version.version, spec.player, spec.level].join("|"),
  ).map((group) => {
    const { spec } = group[0]!;
    const wins = group.filter(({ result }) => result.won === true).length;
    const deckTotals = new Map<number, { games: number; wins: number }>();
    for (const game of group) {
      const entry = deckTotals.get(game.spec.deckIndex) ?? { games: 0, wins: 0 };
      entry.games += 1;
      if (game.result.won === true) entry.wins += 1;
      deckTotals.set(game.spec.deckIndex, entry);
    }
    const deckResults: RulerDeckResult[] = [...deckTotals.entries()]
      .sort(([a], [b]) => a - b)
      .map(([deckIndex, entry]) => ({ deckIndex, ...entry }));
    return {
      rulerVersion: spec.rulerVersion,
      personaId: spec.persona.id,
      personaVersion: spec.version.version,
      deckId: spec.version.deckId,
      player: spec.player,
      level: spec.level,
      games: group.length,
      wins,
      botDecks: deckResults.map((deck) => deck.deckIndex),
      deckResults,
      unfinished: group.filter(({ result }) => result.won === null).length,
      winRate: wins / group.length,
      interval: wilsonInterval(wins, group.length),
      avgTurns: average(group.map(({ result }) => result.turns)),
      avgPoints: average(group.map(({ result }) => result.points)),
      avgBotPoints: average(group.map(({ result }) => result.botPoints)),
      paired: null,
      inheritedFromVersion: null,
      noEffectOnPlay: false,
    };
  });
}

/**
 * Média do grupo por jogador e bot: cada persona pesa igual, mesmo com a
 * bateria pela metade. A margem usa o número efetivo de partidas, que é o total
 * quando todas jogaram o mesmo tanto. `deckWinRate` é a média por deck do bot:
 * cada deck pesa igual, independente de quantas vezes entrou.
 */
export function summarizeGroup(rows: readonly RulerRow[]): RulerGroupRow[] {
  return groupBy(rows, (row) => `${row.player}|${row.level}`).map((group) => {
    const games = group.reduce((sum, row) => sum + row.games, 0);
    const wins = group.reduce((sum, row) => sum + row.wins, 0);
    const winRate = average(group.map((row) => row.winRate));
    const effective = group.length ** 2 / group.reduce((sum, row) => sum + 1 / row.games, 0);
    const interval = wilsonInterval(winRate * effective, effective);
    const deckTotals = new Map<number, { games: number; wins: number }>();
    for (const row of group) {
      for (const deck of row.deckResults ?? []) {
        const entry = deckTotals.get(deck.deckIndex) ?? { games: 0, wins: 0 };
        entry.games += deck.games;
        entry.wins += deck.wins;
        deckTotals.set(deck.deckIndex, entry);
      }
    }
    const deckResults: RulerGroupDeckResult[] = [...deckTotals.entries()]
      .sort(([a], [b]) => a - b)
      .map(([deckIndex, entry]) => ({
        deckIndex,
        ...entry,
        winRate: entry.games === 0 ? 0 : entry.wins / entry.games,
      }));
    return {
      player: group[0]!.player,
      level: group[0]!.level,
      personas: group.length,
      decks: new Set(group.flatMap((row) => row.botDecks)).size,
      games,
      wins,
      winRate,
      interval,
      margin: (interval.high - interval.low) / 2,
      deckResults,
      deckWinRate: average(deckResults.map((deck) => deck.winRate)),
    };
  });
}

/** Persona enfraquecida de propósito (controle): sem habilidade e com pesos ruins. */
export function weakenedPersona(persona: Persona): Persona {
  return { ...persona, skill: 0, style: EASY_WEIGHTS };
}

export interface RulerDifference {
  readonly games: number;
  /** Taxa de vitórias de `b` menos a de `a`, partida a partida na mesma seed. */
  readonly difference: number;
  readonly interval: Interval;
}

/** Diferença pareada entre duas medições da mesma bateria (IC95% normal). */
export function pairedDifference(
  a: readonly RulerPlayed[],
  b: readonly RulerPlayed[],
): RulerDifference {
  const slot = ({ spec }: RulerPlayed): string =>
    [spec.level, spec.deckIndex, spec.pair, spec.personaSeat].join("|");
  const base = new Map(a.map((game) => [slot(game), game.result.won === true ? 1 : 0]));
  const diffs: number[] = [];
  for (const game of b) {
    const before = base.get(slot(game));
    if (before !== undefined) diffs.push((game.result.won === true ? 1 : 0) - before);
  }
  const n = diffs.length;
  const mean = average(diffs);
  const variance = n < 2 ? 0 : diffs.reduce((sum, d) => sum + (d - mean) ** 2, 0) / (n - 1);
  const half = n < 2 ? 1 : 1.959963984540054 * Math.sqrt(variance / n);
  return { games: n, difference: mean, interval: { low: mean - half, high: mean + half } };
}

function gameSlot({ spec }: { readonly spec: RulerGameSpec }): string {
  return [spec.level, spec.deckIndex, spec.pair, spec.personaSeat].join("|");
}

/**
 * Diferença pareada só quando os dois lados são a mesma medição comparável:
 * mesma régua, mesma persona, mesmo jogador e exatamente os mesmos pares
 * (mesmos slots de partida). Sem versão anterior comparável devolve `null`,
 * nunca zero.
 */
export function comparablePairedDifference(
  before: readonly RulerPlayed[],
  after: readonly RulerPlayed[],
): RulerDifference | null {
  if (before.length === 0 || after.length === 0) return null;
  const firstBefore = before[0]!.spec;
  const firstAfter = after[0]!.spec;
  if (
    firstBefore.rulerVersion !== firstAfter.rulerVersion ||
    firstBefore.player !== firstAfter.player ||
    firstBefore.persona.id !== firstAfter.persona.id
  ) {
    return null;
  }
  const sameContext = (game: RulerPlayed, ref: RulerGameSpec): boolean =>
    game.spec.rulerVersion === ref.rulerVersion &&
    game.spec.player === ref.player &&
    game.spec.persona.id === ref.persona.id;
  if (!before.every((game) => sameContext(game, firstBefore))) return null;
  if (!after.every((game) => sameContext(game, firstAfter))) return null;
  const slotsOf = (games: readonly RulerPlayed[]): string =>
    [...new Set(games.map(gameSlot))].sort().join(";");
  if (slotsOf(before) !== slotsOf(after)) return null;
  const diff = pairedDifference(before, after);
  return diff.games > 0 && diff.games === before.length && diff.games === after.length
    ? diff
    : null;
}

/**
 * Partidas por versão para separar duas versões a `delta` de distância, com
 * duas amostras independentes, 95% de confiança e 80% de poder.
 */
export function gamesToSeparate(rate: number, delta = 0.05): number {
  const p1 = Math.min(1 - delta, Math.max(0, rate - delta / 2));
  const p2 = p1 + delta;
  const mean = (p1 + p2) / 2;
  const root =
    1.959963984540054 * Math.sqrt(2 * mean * (1 - mean)) +
    0.8416212335729143 * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2));
  return Math.ceil((root / delta) ** 2);
}
