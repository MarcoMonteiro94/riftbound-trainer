/**
 * Extensão Ranked (F8, #1008 e #1177): aplica a atualização Elo/MMR
 * autoritativa uma única vez quando uma partida de sala `ranked` termina
 * (vitória/derrota, incluindo conceder, timeout que termina e desconexão que
 * concede). Salas casuais/privadas/practice nunca tocam o rating. O store é
 * idempotente por `matchId` (reconnect/replay/double-finalize não duplicam);
 * erros de persistência são logados sem derrubar o broadcast do resultado.
 *
 * Depois que o `state` final abre o resultado, cada assento recebe só o
 * próprio `rankedResult` (antes → depois, pico, jogos) ou o erro com o
 * resultado final preservado. Assentos reidratados recebem o mesmo dado pelo
 * snapshot do `welcome`.
 */

import type { GameEndReason, Seat } from "@/lib/sim/engine";
import {
  PROTOCOL_VERSION,
  abandonedSeriesResult,
  rankedResultForSeat,
  type RankedResultView,
} from "@/lib/sim/online";
import { PERSONA_RANKED_IDS } from "../personas";
import type { ActiveRoom } from "../room-types";
import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export const RANKED_RESULT_ERROR = "Ranked rating is unavailable.";

/**
 * Ranked identity of a seat (#1008/#1316/#1317): the verified account id, or
 * the persona's fixed `ranked_id` from migration 0016 when the seat is a
 * persona (never an Auth account). Both go through the same Elo repository.
 */
function rankedAccountOf(room: ActiveRoom, seat: Seat): string | undefined {
  const record = room.seats[seat];
  if (record === undefined) return undefined;
  if (record.accountId !== undefined) return record.accountId;
  if (record.personaId !== undefined) return PERSONA_RANKED_IDS[record.personaId];
  return undefined;
}

/** Records one Elo update, for a single match or for a whole series. */
async function recordResult(
  rt: RoomRuntime,
  room: ActiveRoom,
  match: {
    readonly matchId: string;
    readonly winnerSeat: Seat;
    readonly reason: GameEndReason;
    readonly now: number;
  },
): Promise<void> {
  const accountP1 = rankedAccountOf(room, "p1");
  const accountP2 = rankedAccountOf(room, "p2");
  if (accountP1 === undefined || accountP2 === undefined || accountP1 === accountP2) {
    room.rankedResultError = RANKED_RESULT_ERROR;
    delete room.rankedResults;
    rt.onError(new Error("Ranked match finished without two distinct accounts; rating skipped"));
    return;
  }
  try {
    const result = await rt.store.recordRankedMatch({ ...match, accountP1, accountP2 });
    const profiles = { p1: result.p1, p2: result.p2 };
    const results: Partial<Record<Seat, RankedResultView>> = {};
    results.p1 = rankedResultForSeat(result.match, profiles, "p1");
    results.p2 = rankedResultForSeat(result.match, profiles, "p2");
    room.rankedResults = results;
    delete room.rankedResultError;
  } catch (error) {
    room.rankedResultError = RANKED_RESULT_ERROR;
    delete room.rankedResults;
    rt.onError(error);
  }
}

function sendResults(rt: RoomRuntime, room: ActiveRoom, matchId: string): void {
  for (const seat of ["p1", "p2"] as const) {
    const connection = room.conns[seat];
    if (connection === undefined) continue;
    const result = room.rankedResults?.[seat] ?? null;
    rt.send(connection, {
      type: "rankedResult",
      v: PROTOCOL_VERSION,
      matchId,
      result,
      error: result === null ? (room.rankedResultError ?? RANKED_RESULT_ERROR) : null,
    });
  }
}

export function createRankedExtension(rt: RoomRuntime): RoomExtension {
  return {
    name: "ranked",
    onMatchStarted(room) {
      delete room.rankedResults;
      delete room.rankedResultError;
    },
    async onMatchFinished(room, session, info) {
      // A best of 3 counts once, when the series ends (#1487).
      if (room.record.mode !== "ranked" || room.record.series !== undefined) return;
      const status = session.state.status;
      if (status.kind !== "finished") return;
      await recordResult(rt, room, {
        matchId: session.matchId,
        winnerSeat: status.winner,
        reason: status.reason,
        now: info.finishedAt,
      });
    },
    onStateCommitted(room, info) {
      if (!info.finished || room.record.mode !== "ranked") return;
      if (room.record.series !== undefined) return;
      sendResults(rt, room, info.session.matchId);
    },
    async onSeriesAbandoned(room) {
      const series = room.record.series?.state;
      if (room.record.mode !== "ranked" || !series) return;
      const result = abandonedSeriesResult(series);
      if (result === null) return;
      await recordResult(rt, room, {
        matchId: result.matchId,
        winnerSeat: result.winner,
        reason: "victory",
        now: rt.now(),
      });
    },
    async onSeriesFinished(room, info) {
      if (room.record.mode !== "ranked") return;
      const series = room.record.series?.state;
      // Keyed by the last game: one row per series.
      const matchId = series?.games.at(-1)?.matchId;
      if (!series || series.winner === null || matchId === undefined) return;
      await recordResult(rt, room, {
        matchId,
        winnerSeat: series.winner,
        reason: series.endedBy === "concede" ? "concede" : "victory",
        now: info.finishedAt,
      });
      sendResults(rt, room, matchId);
      rt.broadcastRoom(room);
    },
  };
}
