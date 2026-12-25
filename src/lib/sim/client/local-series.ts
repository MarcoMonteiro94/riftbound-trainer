/**
 * Melhor de 3 contra o bot (#1498), sem servidor: as regras são as de
 * `online/series.ts`, a mesa joga um jogo por vez no controller de sempre e o
 * que liga um jogo ao outro fica no localStorage.
 *
 * TypeScript puro: o storage entra por argumento (o padrão é o do navegador).
 */

import { z } from "zod";
import { DEFAULT_SEAT_COSMETICS } from "@/lib/cosmetics";
import {
  applySideboard,
  deckListToConfig,
  getCardCatalog,
  type DeckList,
  type SideboardChanges,
} from "@/lib/sim/cards";
import type { CardDefinitionMap, GameConfigInput, GameState, Seat } from "@/lib/sim/engine";
import type { RoomDeckSnapshot } from "@/lib/sim/online/store";
import {
  concedeSeries,
  endGame,
  newSeries,
  nextGameSetup,
  requestSeriesConcede,
  startGame,
  submitSideboard,
  usedBattlefields,
  type SeriesState,
} from "@/lib/sim/online/series";
import type { ResumeHistory } from "./match-controller";
import type { PracticeMatchSetup } from "./practice-decks";

export const LOCAL_SERIES_KEY = "riftbound.practice.series";

/** The log of a finished game: what brings its final board back after a reload. */
export type LocalGameLog = ResumeHistory & { readonly hash: string };

export interface LocalSeriesRecord {
  readonly v: 1;
  /** The setup the series belongs to (seed, opponent, decks, First Player). */
  readonly key: string;
  /** The series with its current game started and not yet scored. */
  readonly running: SeriesState;
  /** Set once that game is over; undoing the game drops it. */
  readonly ended: { readonly series: SeriesState; readonly log: LocalGameLog } | null;
  /** The result window was left for the sideboard. */
  readonly sideboardOpen: boolean;
}

/** The series as it stands now. */
export const localSeries = (record: LocalSeriesRecord): SeriesState =>
  record.ended?.series ?? record.running;

const matchId = (series: SeriesState, game: number) => `${series.id}-g${game}`;

const snapshot = (list: DeckList): RoomDeckSnapshot => ({
  list,
  // Only a server reads these: a local series has no seats to show them to.
  meta: {
    source: "starter",
    deckId: null,
    name: "",
    legend: list.legend,
    champion: list.champion,
  },
  cosmetics: DEFAULT_SEAT_COSMETICS,
  cardArts: {},
});

export function newLocalSeries(
  key: string,
  id: string,
  lists: Readonly<Record<Seat, DeckList>>,
): LocalSeriesRecord {
  const series = newSeries(id, { p1: snapshot(lists.p1), p2: snapshot(lists.p2) });
  return {
    v: 1,
    key,
    running: startGame(series, matchId(series, 1)),
    ended: null,
    sideboardOpen: false,
  };
}

/** Game 1 keeps the match seed; each later game shuffles differently, always the same way. */
const gameSeed = (seed: number, game: number): number =>
  (seed + Math.imul(game - 1, 0x9e3779b1)) >>> 0;

export interface LocalSeriesMatchOptions {
  /** The match seed (the one in the link). */
  readonly seed: number;
  /** "Who goes first", for game 1 only: from game 2 on the series decides. */
  readonly first?: Seat;
}

/**
 * The config of the current game: `base` (the single game of the same decks)
 * with the series seed, setup steps, used battlefields, turn order and lists.
 */
export function localSeriesMatch(
  base: PracticeMatchSetup,
  record: LocalSeriesRecord,
  { seed, first }: LocalSeriesMatchOptions,
): PracticeMatchSetup {
  const series = record.running;
  const game = series.games.length;
  let defs: CardDefinitionMap = base.defs;
  const deck = (seat: Seat): GameConfigInput["players"]["p1"] => {
    const list = series.lists[seat];
    if (JSON.stringify(list) === JSON.stringify(series.decks[seat].list)) {
      return base.config.players[seat];
    }
    const converted = deckListToConfig(list, getCardCatalog());
    defs = { ...defs, ...converted.defs };
    return converted.config;
  };
  const players = { p1: deck("p1"), p2: deck("p2") };
  const { firstPlayer: _drawn, ...rest } = base.config;
  const config: GameConfigInput = {
    ...rest,
    seed: gameSeed(seed, game),
    players,
    // The battlefield pick is what the series counts, so every game has the setup steps.
    setup: "interactive",
    ...(game === 1
      ? first === undefined
        ? {}
        : { firstPlayer: first }
      : nextGameSetup({ ...series, games: series.games.slice(0, -1) })),
  };
  return { config, defs, rules: base.rules };
}

/**
 * Scores the current game. A record that already has it scored is returned as
 * is (a reload replays the finished game).
 */
export function finishLocalGame(
  record: LocalSeriesRecord,
  config: GameConfigInput,
  state: GameState,
  log: LocalGameLog,
): LocalSeriesRecord {
  if (record.ended !== null || state.status.kind !== "finished") return record;
  const series = endGame(
    record.running,
    {
      matchId: record.running.games.at(-1)!.matchId,
      winner: state.status.winner,
      firstPlayer: state.turn.firstPlayer,
      reason: state.status.reason,
      used: usedBattlefields(config, log.intents.slice(0, log.applied)),
      points: { p1: state.players.p1.points, p2: state.players.p2.points },
    },
    // No clock against the bot: the window between games has no deadline.
    0,
    { sideboardMs: 0, drawMs: 0 },
  );
  return { ...record, ended: { series, log } };
}

/** The game was undone: its result no longer stands. */
export function reopenLocalGame(record: LocalSeriesRecord): LocalSeriesRecord {
  return record.ended === null ? record : { ...record, ended: null, sideboardOpen: false };
}

export type NextGameResult =
  | { readonly ok: true; readonly record: LocalSeriesRecord }
  | { readonly ok: false; readonly message: string };

/** Starts the next game with the player's changes; the bot keeps its list. */
export function nextLocalGame(
  record: LocalSeriesRecord,
  changes: SideboardChanges,
): NextGameResult {
  const series = record.ended?.series ?? record.running;
  const submitted = submitSideboard(
    series,
    "p1",
    { ...changes, game: series.games.length + 1 },
    applySideboard,
  );
  if (!submitted.ok) return { ok: false, message: submitted.message };
  return {
    ok: true,
    record: {
      ...record,
      running: startGame(submitted.series, matchId(series, series.games.length + 1)),
      ended: null,
      sideboardOpen: false,
    },
  };
}

/**
 * Gives the whole series up. While a game is running this only marks it: the
 * caller then concedes that game, which ends the series.
 */
export function concedeLocalSeries(record: LocalSeriesRecord, seat: Seat): LocalSeriesRecord {
  if (record.ended === null) {
    return { ...record, running: requestSeriesConcede(record.running, seat) };
  }
  return {
    ...record,
    sideboardOpen: false,
    ended: { ...record.ended, series: concedeSeries(record.ended.series, seat) },
  };
}

// The rules own the shape of the series; storage only has to tell a record from junk.
const seriesSchema = z.looseObject({
  id: z.string(),
  decks: z.looseObject({ p1: z.looseObject({}), p2: z.looseObject({}) }),
  lists: z.looseObject({ p1: z.looseObject({}), p2: z.looseObject({}) }),
  games: z.array(z.looseObject({ matchId: z.string() })).min(1),
  used: z.looseObject({ p1: z.array(z.string()), p2: z.array(z.string()) }),
});

const recordSchema = z.object({
  v: z.literal(1),
  key: z.string(),
  running: seriesSchema,
  ended: z
    .object({
      series: seriesSchema,
      log: z.looseObject({
        intents: z.array(z.looseObject({})),
        applied: z.number().int().nonnegative(),
        hash: z.string(),
      }),
    })
    .nullable(),
  sideboardOpen: z.boolean(),
});

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function clearLocalSeries(store: Storage | null = browserStorage()): void {
  try {
    store?.removeItem(LOCAL_SERIES_KEY);
  } catch {
    // Nothing to do: see `writeLocalSeries`.
  }
}

/** The saved series of this setup, or null. */
export function readLocalSeries(
  key: string,
  store: Storage | null = browserStorage(),
): LocalSeriesRecord | null {
  try {
    const raw = store?.getItem(LOCAL_SERIES_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    const parsed = recordSchema.safeParse(value);
    return parsed.success && parsed.data.key === key ? (value as LocalSeriesRecord) : null;
  } catch {
    return null;
  }
}

export function writeLocalSeries(
  record: LocalSeriesRecord,
  store: Storage | null = browserStorage(),
): void {
  try {
    store?.setItem(LOCAL_SERIES_KEY, JSON.stringify(record));
  } catch {
    // The series goes on; only the memory across reloads is lost.
  }
}
