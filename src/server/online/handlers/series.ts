/**
 * Mensagens da melhor de 3 (#1487): confirmar o próximo jogo (com as trocas do
 * sideboard), voltar atrás no pronto (#1488) e desistir da série inteira. Toda
 * recusa vai marcada como da série, para a página não a confundir com outra.
 */

import {
  concedeSeries,
  requestSeriesConcede,
  submitSideboard,
  withdrawReady,
  withoutSeriesConcede,
  type ClientMessage,
  type SeriesState,
} from "@/lib/sim/online";
import { applySideboard } from "@/lib/sim/cards";
import type { Seat } from "@/lib/sim/engine";
import { applyIntentEnvelope, startNextSeriesGame } from "../room-match";
import { publishSeries, saveSeries, seriesOf, withSeries } from "../series";
import type { ActiveRoom, RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

type ReadyMessage = Extract<ClientMessage, { type: "seriesReady" }>;
type UnreadyMessage = Extract<ClientMessage, { type: "seriesUnready" }>;

interface SeriesPlayer {
  readonly room: ActiveRoom;
  readonly seat: Seat;
  readonly state: SeriesState;
}

function seriesPlayer(rt: RoomRuntime, connection: RoomConnection): SeriesPlayer | null {
  const binding = rt.bindingOf(connection);
  if (binding === undefined) {
    rt.sendSeriesError(connection, "unauthorized", "Join or resume a room first");
    return null;
  }
  const state = seriesOf(binding.room);
  if (state === null || state.winner !== null) {
    rt.sendSeriesError(connection, "not_allowed", "There is no series being played");
    return null;
  }
  return { room: binding.room, seat: binding.seat, state };
}

/**
 * Records a seat as ready for the next game, starting it when both are. Also
 * used by the persona extension.
 */
export async function readySeriesSeat(
  rt: RoomRuntime,
  room: ActiveRoom,
  seat: Seat,
  request: {
    readonly game: number;
    readonly swaps: ReadyMessage["swaps"];
    readonly champion?: string;
  },
): Promise<
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly code: "not_allowed" | "invalid_deck" | "storage_error";
      readonly message: string;
    }
> {
  const state = seriesOf(room);
  if (state === null) {
    return { ok: false, code: "not_allowed", message: "There is no series being played" };
  }
  const result = submitSideboard(state, seat, request, applySideboard);
  if (!result.ok) return result;
  const nextRecord = withSeries(room.record, result.series);
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
    return { ok: false, code: "storage_error", message: "Your changes could not be saved" };
  }
  room.record = nextRecord;
  const ready = result.series.between?.ready;
  if (ready?.p1 === true && ready.p2 === true) {
    if (await startNextSeriesGame(rt, room)) return { ok: true };
  }
  await publishSeries(rt, room);
  return { ok: true };
}

export async function handleSeriesReady(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: ReadyMessage,
): Promise<void> {
  const player = seriesPlayer(rt, connection);
  if (player === null) return;
  const result = await readySeriesSeat(rt, player.room, player.seat, message);
  if (!result.ok) rt.sendSeriesError(connection, result.code, result.message);
}

export async function handleSeriesUnready(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: UnreadyMessage,
): Promise<void> {
  const player = seriesPlayer(rt, connection);
  if (player === null) return;
  const { room, seat, state } = player;
  const result = withdrawReady(state, seat, message.game);
  if (!result.ok) {
    rt.sendSeriesError(connection, result.code, result.message);
    return;
  }
  if (!(await saveSeries(rt, room, result.series))) {
    room.record = withSeries(room.record, state);
    rt.sendSeriesError(connection, "storage_error", "Your changes could not be saved");
    return;
  }
  await publishSeries(rt, room);
}

export async function handleSeriesConcede(
  rt: RoomRuntime,
  connection: RoomConnection,
): Promise<void> {
  const player = seriesPlayer(rt, connection);
  if (player === null) return;
  const { room, seat, state } = player;

  if (state.between !== null) {
    if (!(await saveSeries(rt, room, concedeSeries(state, seat)))) {
      room.record = withSeries(room.record, state);
      rt.sendSeriesError(connection, "storage_error", "The series could not be saved");
      return;
    }
    room.status = "finished";
    room.finishedAt = rt.now();
    await rt.syncFinishedRoomExpiry(room);
    rt.broadcastRoom(room);
    await publishSeries(rt, room);
    return;
  }

  // During a game the series ends with the game's own concede. The request is
  // saved first, so the result already knows the series is over.
  const session = room.session;
  if (session === null) {
    rt.sendSeriesError(connection, "not_ready", "The match has not started");
    return;
  }
  if (!(await saveSeries(rt, room, requestSeriesConcede(state, seat)))) {
    room.record = withSeries(room.record, state);
    rt.sendSeriesError(connection, "storage_error", "The series could not be saved");
    return;
  }
  const seq = session.seq;
  const outcome = await applyIntentEnvelope(rt, room, seat, {
    intentId: `series-concede-${seat}-${session.matchId}-${seq}`,
    expectedSeq: seq,
    intent: { type: "concede", seat },
  });
  if (outcome.ok) return;
  const current = seriesOf(room);
  if (current !== null) await saveSeries(rt, room, withoutSeriesConcede(current));
  rt.sendRejected(connection, outcome.code, outcome.message, outcome.seq);
}
