/**
 * Melhor de 3 (#1487, docs/best-of-3.md): o estado da série e as transições,
 * puros. Quem chama passa o relógio, os prazos e a função de sideboard
 * (#1486); o servidor grava o estado junto da sala.
 *
 * Regras: Core Rules 488 e Tournament Rules 403, 404, 407.4, 410.
 */

import {
  SEATS,
  battlefieldOptions,
  opponentOf,
  type GameConfigInput,
  type GameEndReason,
  type IntentInput,
  type Seat,
} from "@/lib/sim/engine";
import type { DeckList, SideboardChanges, SideboardResult } from "@/lib/sim/cards";
import type { SeriesView } from "./protocol";
import type { RoomDeckSnapshot } from "./store";

export const SERIES_BEST_OF = 3;
export const SERIES_WINS_NEEDED = 2;

/** `applySideboard` of #1486, passed in so these rules stay pure. */
export type ApplySideboard = (list: DeckList, changes: SideboardChanges) => SideboardResult;

export interface SeriesGame {
  readonly matchId: string;
  /** `null` while the game is being played; `winner: null` is a draw. */
  readonly result: {
    readonly winner: Seat | null;
    readonly firstPlayer: Seat;
    /** Final points (#1488); absent in a series stored before them. */
    readonly points?: Readonly<Record<Seat, number>>;
  } | null;
}

export interface SeriesBetween {
  readonly deadlineAt: number;
  /** False after a drawn game. */
  readonly sideboarding: boolean;
  readonly ready: Partial<Record<Seat, boolean>>;
  /** Lists for the next game, only for seats that changed something. */
  readonly submitted: Partial<Record<Seat, DeckList>>;
  /** An earlier start, while the only ready seat waits for one who left. */
  readonly hurryAt?: number;
}

/** When the next game starts without waiting any longer. */
export function betweenDeadline(between: SeriesBetween): number {
  return Math.min(between.deadlineAt, between.hurryAt ?? between.deadlineAt);
}

/**
 * Whoever stayed and is ready does not wait out the whole window for someone
 * who left: the game starts at `hurryAt`, unless the other one comes back.
 */
export function hurrySeries(
  series: SeriesState,
  present: Readonly<Record<Seat, boolean>>,
  hurryAt: number,
): SeriesState {
  const between = series.between;
  if (between === null) return series;
  const ready = SEATS.filter((seat) => between.ready[seat] === true);
  const waiting = ready.length === 1 && present[ready[0]!] && !present[opponentOf(ready[0]!)];
  if (waiting === (between.hurryAt !== undefined)) return series;
  return { ...series, between: { ...between, hurryAt: waiting ? hurryAt : undefined } };
}

export interface SeriesState {
  readonly id: string;
  /** The registered decks: a new series starts from these again. */
  readonly decks: Readonly<Record<Seat, RoomDeckSnapshot>>;
  /** The lists of the current (or last) game. */
  readonly lists: Readonly<Record<Seat, DeckList>>;
  readonly games: readonly SeriesGame[];
  /** Battlefield definition ids each seat can no longer bring (488.5). */
  readonly used: Readonly<Record<Seat, readonly string[]>>;
  readonly between: SeriesBetween | null;
  /** Non-null once the series is over. */
  readonly winner: Seat | null;
  readonly endedBy: "games" | "concede" | null;
  /** A seat asked to concede the series while its game was running. */
  readonly concedeRequest?: Seat;
}

/** A best-of-3 room; `state` stays null until the first game starts. */
export interface RoomSeries {
  readonly bestOf: typeof SERIES_BEST_OF;
  readonly state: SeriesState | null;
}

export type SeriesPhase = "game" | "between" | "over";

/** A series that started and has no winner yet. */
export function isOpenSeries(series: RoomSeries | undefined): boolean {
  return series !== undefined && series.state !== null && series.state.winner === null;
}

/**
 * How a series both players walked away from counts (Tournament Rules 407.4:
 * the player ahead on games wins the match): the leader and the last finished
 * game, or `null` when the games are level.
 */
export function abandonedSeriesResult(
  series: SeriesState,
): { readonly winner: Seat; readonly matchId: string } | null {
  const wins = seriesWins(series);
  const matchId = series.games.findLast((game) => game.result !== null)?.matchId;
  if (series.winner !== null || wins.p1 === wins.p2 || matchId === undefined) return null;
  return { winner: wins.p1 > wins.p2 ? "p1" : "p2", matchId };
}

export function newSeries(
  id: string,
  decks: Readonly<Record<Seat, RoomDeckSnapshot>>,
): SeriesState {
  return {
    id,
    decks,
    lists: { p1: decks.p1.list, p2: decks.p2.list },
    games: [],
    used: { p1: [], p2: [] },
    between: null,
    winner: null,
    endedBy: null,
  };
}

export function seriesPhase(series: SeriesState): SeriesPhase {
  if (series.winner !== null) return "over";
  return series.between === null ? "game" : "between";
}

export function seriesWins(series: SeriesState): Record<Seat, number> {
  const wins = { p1: 0, p2: 0 };
  for (const { result } of series.games) {
    if (result !== null && result.winner !== null) wins[result.winner] += 1;
  }
  return wins;
}

/** Config fields of the next game; empty for the first one. */
export function nextGameSetup(
  series: SeriesState,
): Pick<GameConfigInput, "removedBattlefields" | "turnOrderChooser" | "firstPlayer"> {
  const last = series.games.at(-1)?.result;
  if (last === undefined || last === null) return {};
  const removed = SEATS.some((seat) => series.used[seat].length > 0)
    ? { removedBattlefields: { p1: [...series.used.p1], p2: [...series.used.p2] } }
    : {};
  // Drawn game: whoever began begins again, with no choice.
  return last.winner === null
    ? { ...removed, firstPlayer: last.firstPlayer }
    : { ...removed, turnOrderChooser: opponentOf(last.winner) };
}

/** Starts the next game with the lists sent between games. */
export function startGame(series: SeriesState, matchId: string): SeriesState {
  return {
    ...series,
    lists: {
      p1: series.between?.submitted.p1 ?? series.lists.p1,
      p2: series.between?.submitted.p2 ?? series.lists.p2,
    },
    games: [...series.games, { matchId, result: null }],
    between: null,
  };
}

/**
 * The battlefields both seats brought to a game, read from its setup picks.
 * Empty until both picked: a pick that was never revealed was not used.
 */
export function usedBattlefields(
  config: GameConfigInput,
  intents: readonly IntentInput[],
): Partial<Record<Seat, string>> {
  const used: Partial<Record<Seat, string>> = {};
  for (const intent of intents) {
    if (intent.type !== "chooseBattlefield") continue;
    const defId = battlefieldOptions(config, intent.seat)[intent.index];
    if (defId !== undefined) used[intent.seat] = defId;
  }
  return used.p1 === undefined || used.p2 === undefined ? {} : used;
}

export interface GameOutcome {
  readonly matchId: string;
  readonly winner: Seat | null;
  readonly firstPlayer: Seat;
  readonly reason: GameEndReason;
  readonly used: Partial<Record<Seat, string>>;
  readonly points?: Readonly<Record<Seat, number>>;
}

export interface SeriesTiming {
  /** Sideboarding window after a game with a winner. */
  readonly sideboardMs: number;
  /** Window after a drawn game, where there is nothing to change. */
  readonly drawMs: number;
}

/** Records the running game's result; recording it twice changes nothing. */
export function endGame(
  series: SeriesState,
  outcome: GameOutcome,
  now: number,
  timing: SeriesTiming,
): SeriesState {
  const current = series.games.at(-1);
  if (current === undefined || current.matchId !== outcome.matchId || current.result !== null) {
    return series;
  }
  const { winner } = outcome;
  const { concedeRequest, ...rest } = series;
  const next: SeriesState = {
    ...rest,
    games: [
      ...series.games.slice(0, -1),
      {
        matchId: current.matchId,
        result: {
          winner,
          firstPlayer: outcome.firstPlayer,
          ...(outcome.points === undefined ? {} : { points: outcome.points }),
        },
      },
    ],
    used: winner === null ? series.used : addUsed(series.used, outcome.used),
  };
  const conceded =
    concedeRequest !== undefined &&
    outcome.reason === "concede" &&
    winner === opponentOf(concedeRequest);
  if (winner !== null && (conceded || seriesWins(next)[winner] >= SERIES_WINS_NEEDED)) {
    return { ...next, winner, endedBy: conceded ? "concede" : "games" };
  }
  return {
    ...next,
    between: {
      deadlineAt: now + (winner === null ? timing.drawMs : timing.sideboardMs),
      sideboarding: winner !== null,
      ready: {},
      submitted: {},
    },
  };
}

function addUsed(
  used: SeriesState["used"],
  added: Partial<Record<Seat, string>>,
): SeriesState["used"] {
  const of = (seat: Seat) => {
    const defId = added[seat];
    return defId === undefined || used[seat].includes(defId) ? used[seat] : [...used[seat], defId];
  };
  return { p1: of("p1"), p2: of("p2") };
}

export type SubmitResult =
  | { readonly ok: true; readonly series: SeriesState }
  | {
      readonly ok: false;
      readonly code: "not_allowed" | "invalid_deck";
      readonly message: string;
    };

/**
 * A seat's changes for game `game`, which also marks it ready. Changes are
 * relative to the previous game's list; sending again replaces them.
 */
export function submitSideboard(
  series: SeriesState,
  seat: Seat,
  request: SideboardChanges & { readonly game: number },
  apply: ApplySideboard,
): SubmitResult {
  const refuse = (message: string): SubmitResult => ({
    ok: false,
    code: "not_allowed",
    message,
  });
  const between = series.between;
  if (series.winner !== null || between === null) {
    return refuse("Sideboarding is only open between games");
  }
  if (request.game !== series.games.length + 1) return refuse("That game is not the next one");
  const changed = (request.swaps?.length ?? 0) > 0 || request.champion !== undefined;
  if (changed && !between.sideboarding) return refuse("No sideboarding after a drawn game");
  const submitted = { ...between.submitted };
  if (changed) {
    const outcome = apply(series.lists[seat], {
      ...(request.swaps === undefined ? {} : { swaps: request.swaps }),
      ...(request.champion === undefined ? {} : { champion: request.champion }),
    });
    if (!outcome.ok) return { ok: false, code: "invalid_deck", message: outcome.reason };
    submitted[seat] = outcome.list;
  } else {
    delete submitted[seat];
  }
  return {
    ok: true,
    series: {
      ...series,
      between: { ...between, ready: { ...between.ready, [seat]: true }, submitted },
    },
  };
}

/**
 * Takes a seat's ready back ("Change again"). The list it sent stays: it is
 * what a new `seriesReady` replaces, and what starts if the window closes first.
 */
export function withdrawReady(series: SeriesState, seat: Seat, game: number): SubmitResult {
  const refuse = (message: string): SubmitResult => ({ ok: false, code: "not_allowed", message });
  const between = series.between;
  if (series.winner !== null) return refuse("The series is over");
  if (between === null) return refuse("The next game has already started");
  if (game !== series.games.length + 1) return refuse("That game is not the next one");
  return {
    ok: true,
    series: { ...series, between: { ...between, ready: { ...between.ready, [seat]: false } } },
  };
}

/** Marks a series concede that will be settled by conceding the running game. */
export function requestSeriesConcede(series: SeriesState, seat: Seat): SeriesState {
  return { ...series, concedeRequest: seat };
}

export function withoutSeriesConcede(series: SeriesState): SeriesState {
  if (series.concedeRequest === undefined) return series;
  return { ...series, concedeRequest: undefined };
}

/** Concedes the series between games; a finished series does not change. */
export function concedeSeries(series: SeriesState, seat: Seat): SeriesState {
  if (series.winner !== null) return series;
  return {
    ...withoutSeriesConcede(series),
    between: null,
    winner: opponentOf(seat),
    endedBy: "concede",
  };
}

const sideboardCount = (list: DeckList): number =>
  (list.sideboard ?? []).reduce((total, entry) => total + entry.count, 0);

/**
 * What one viewer learns about the series. `null` is a spectator. The only
 * thing about a sideboard that reaches the other side is how many cards it has.
 */
export function seriesView(series: SeriesState, viewer: Seat | null, now?: number): SeriesView {
  const between = series.between;
  const last = series.games.at(-1)?.result;
  return {
    id: series.id,
    bestOf: SERIES_BEST_OF,
    phase: seriesPhase(series),
    game: series.games.length + (between === null ? 0 : 1),
    wins: seriesWins(series),
    games: series.games.map(({ matchId, result }) => ({
      matchId,
      done: result !== null,
      winner: result?.winner ?? null,
      ...(result?.points === undefined ? {} : { points: { ...result.points } }),
    })),
    usedBattlefields: { p1: [...series.used.p1], p2: [...series.used.p2] },
    winner: series.winner,
    endedBy: series.endedBy,
    ...(between === null
      ? {}
      : {
          between: {
            deadlineAt: betweenDeadline(between),
            ...(now === undefined
              ? {}
              : { remainingMs: Math.max(0, betweenDeadline(between) - now) }),
            sideboarding: between.sideboarding,
            chooser: last?.winner ? opponentOf(last.winner) : null,
            ready: { p1: between.ready.p1 === true, p2: between.ready.p2 === true },
            canUnready: true,
          },
        }),
    // Counted on the previous game's list: swaps are one for one.
    sideboardCount: {
      p1: sideboardCount(series.lists.p1),
      p2: sideboardCount(series.lists.p2),
    },
    ...(viewer === null ? {} : { deck: between?.submitted[viewer] ?? series.lists[viewer] }),
    ...(viewer === null || between?.submitted[viewer] === undefined
      ? {}
      : { previousDeck: series.lists[viewer] }),
  };
}
