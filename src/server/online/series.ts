/**
 * Melhor de 3 na sala online (#1487, docs/best-of-3.md): grava o estado junto
 * da sala e manda a cada assento a sua visão. As regras são puras em
 * `@/lib/sim/online/series`; o começo de cada jogo está em `room-match.ts` e o
 * prazo entre jogos em `extensions/series.ts`.
 */

import {
  PROTOCOL_VERSION,
  endGame,
  hurrySeries,
  seriesView,
  usedBattlefields,
  withoutSeriesConcede,
  type MatchSession,
  type RoomRecord,
  type SeriesState,
} from "@/lib/sim/online";
import type { Seat } from "@/lib/sim/engine";
import { spectatorHubFor } from "./spectator-hub";
import { SEATS } from "./room-support";
import type { ActiveRoom, RoomConnection } from "./room-types";
import type { RoomRuntime } from "./room-runtime";

/** Sideboarding window between games. */
export const DEFAULT_SERIES_SIDEBOARD_MS = 180_000;
/** Window after a drawn game, where nothing can change. */
export const SERIES_DRAW_MS = 30_000;
/** Least time left to whoever comes back to a room that was out of memory. */
export const SERIES_RESUME_MS = 30_000;
/** Most a ready player waits for one who left before the next game. */
export const SERIES_ABSENT_MS = 30_000;

export function seriesOf(room: ActiveRoom): SeriesState | null {
  return room.record.series?.state ?? null;
}

export function isSeriesRunning(room: ActiveRoom): boolean {
  const state = seriesOf(room);
  return state !== null && state.winner === null;
}

export function withSeries(record: RoomRecord, state: SeriesState): RoomRecord {
  return { ...record, series: { bestOf: 3, state } };
}

/**
 * Writes the series with the room. Memory moves on even if the write fails:
 * the game it describes is already saved, and a reload rebuilds the rest.
 */
export async function saveSeries(
  rt: RoomRuntime,
  room: ActiveRoom,
  state: SeriesState,
): Promise<boolean> {
  room.record = withSeries(room.record, state);
  try {
    await rt.store.updateRoom(room.record);
    return true;
  } catch (error) {
    rt.onError(error);
    return false;
  }
}

/** Sends the series to one socket, if it declared that it understands it. */
export function sendSeries(
  rt: RoomRuntime,
  room: ActiveRoom,
  connection: RoomConnection,
  viewer: Seat | null,
): void {
  const state = seriesOf(room);
  if (state === null || connection.series !== true) return;
  const series = seriesView(state, viewer, rt.now());
  rt.send(connection, { type: "series", v: PROTOCOL_VERSION, series });
}

export function broadcastSeries(rt: RoomRuntime, room: ActiveRoom): void {
  for (const seat of SEATS) {
    const connection = room.conns[seat];
    if (connection !== undefined) sendSeries(rt, room, connection, seat);
  }
  for (const spectator of spectatorHubFor(rt)?.connections(room) ?? []) {
    sendSeries(rt, room, spectator, null);
  }
}

/**
 * Records the result of the series game that just ended. `single` is a room
 * with no series, so nothing else changes for it.
 */
export async function recordSeriesGame(
  rt: RoomRuntime,
  room: ActiveRoom,
  session: MatchSession,
): Promise<"single" | "continues" | "over"> {
  const state = seriesOf(room);
  if (state === null) return "single";
  const status = session.state.status;
  if (status.kind !== "finished") return "single";
  const next = endGame(
    state,
    {
      matchId: session.matchId,
      winner: status.winner,
      firstPlayer: session.state.turn.firstPlayer,
      reason: status.reason,
      used: usedBattlefields(session.config, session.reconstructIntents()),
      points: {
        p1: session.state.players.p1.points,
        p2: session.state.players.p2.points,
      },
    },
    rt.now(),
    { sideboardMs: rt.seriesSideboardMs, drawMs: SERIES_DRAW_MS },
  );
  if (next !== state) await saveSeries(rt, room, next);
  return next.winner === null ? "continues" : "over";
}

/**
 * Brings a series loaded from the store up to date with its match: the server
 * may have stopped between saving the game and saving the series, and a
 * deadline that passed while the room was out of memory gets a grace.
 */
export async function reconcileLoadedSeries(rt: RoomRuntime, room: ActiveRoom): Promise<void> {
  const state = seriesOf(room);
  const session = room.session;
  if (state === null || state.winner !== null || session === null) return;
  if (state.between !== null) {
    await extendSeriesDeadline(rt, room);
    return;
  }
  if (session.state.status.kind !== "finished") {
    // A series concede that never reached the game can be asked again.
    const cleared = withoutSeriesConcede(state);
    if (cleared !== state) await saveSeries(rt, room, cleared);
    return;
  }
  if ((await recordSeriesGame(rt, room, session)) === "over") {
    room.status = "finished";
    await rt.notifySeriesFinished(room);
  }
}

/** Shortens or restores the window as seats leave and return; true when saved. */
export async function syncSeriesHurry(rt: RoomRuntime, room: ActiveRoom): Promise<boolean> {
  const state = seriesOf(room);
  if (state === null) return false;
  // A persona has no socket and counts as present.
  const present = { p1: rt.isSeatOccupied(room, "p1"), p2: rt.isSeatOccupied(room, "p2") };
  const next = hurrySeries(state, present, rt.now() + SERIES_ABSENT_MS);
  if (next === state) return false;
  await saveSeries(rt, room, next);
  return true;
}

/** Gives at least `SERIES_RESUME_MS` to answer; true when the deadline moved. */
export async function extendSeriesDeadline(rt: RoomRuntime, room: ActiveRoom): Promise<boolean> {
  const state = seriesOf(room);
  if (state === null || state.between === null) return false;
  const earliest = rt.now() + SERIES_RESUME_MS;
  // Who is present is judged again by the seats that come back.
  const { hurryAt, ...between } = state.between;
  if (hurryAt === undefined && between.deadlineAt >= earliest) return false;
  await saveSeries(rt, room, {
    ...state,
    between: { ...between, deadlineAt: Math.max(between.deadlineAt, earliest) },
  });
  return true;
}

/** Tells everyone where the series stands, after a game or a change between games. */
export async function publishSeries(rt: RoomRuntime, room: ActiveRoom): Promise<void> {
  const state = seriesOf(room);
  if (state === null) return;
  await syncSeriesHurry(rt, room);
  broadcastSeries(rt, room);
  rt.notifySeriesChanged(room);
  if (state.winner !== null) await rt.notifySeriesFinished(room);
}
