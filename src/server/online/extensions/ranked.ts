/**
 * Extensão Ranked (F8, #1008): aplica a atualização Elo/MMR autoritativa uma
 * única vez quando uma partida de sala `ranked` termina (vitória/derrota,
 * incluindo conceder, timeout que termina e desconexão que concede). Salas
 * casuais/privadas/practice nunca tocam o rating. O store é idempotente por
 * `matchId` (reconnect/replay/double-finalize não duplicam); erros de
 * persistência são logados sem derrubar o broadcast do resultado.
 */

import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

export function createRankedExtension(rt: RoomRuntime): RoomExtension {
  return {
    name: "ranked",
    async onMatchFinished(room, session, info) {
      if (room.record.mode !== "ranked") return;
      const status = session.state.status;
      if (status.kind !== "finished") return;
      const accountP1 = room.seats.p1?.accountId;
      const accountP2 = room.seats.p2?.accountId;
      if (accountP1 === undefined || accountP2 === undefined || accountP1 === accountP2) {
        rt.onError(
          new Error("Ranked match finished without two distinct accounts; rating skipped"),
        );
        return;
      }
      try {
        await rt.store.recordRankedMatch({
          matchId: session.matchId,
          accountP1,
          accountP2,
          winnerSeat: status.winner,
          reason: status.reason,
          now: info.finishedAt,
        });
      } catch (error) {
        rt.onError(error);
      }
    },
  };
}
