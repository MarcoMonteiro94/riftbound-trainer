/**
 * Handlers de `undo`/`redo` (F7, issue #980): só aceitam assento ligado a uma
 * sala `practice` em partida `playing`; a mudança é autoritativa no
 * `MatchSession` (rebobinar/reaplicar determinístico), persistida com guarda
 * de `seq` e transmitida como `stateSync` completo com `seq` monotônico aos
 * dois assentos e ao espectador.
 */

import type { ClientMessage } from "@/lib/sim/online";
import { applyHistoryEnvelope } from "../room-match";
import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

type HistoryMessage = Extract<ClientMessage, { type: "undo" | "redo" }>;

export async function handleHistory(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: HistoryMessage,
): Promise<void> {
  const binding = rt.bindingOf(connection);
  if (binding === undefined) {
    rt.sendError(connection, "unauthorized", "Join or resume a room first");
    return;
  }
  const { room } = binding;
  if (room.record.practice !== true) {
    rt.sendRejected(
      connection,
      "not_allowed",
      "Undo and Redo are only available in practice rooms",
      room.session?.seq ?? 0,
      message.intentId,
    );
    return;
  }
  if (
    room.status !== "playing" ||
    room.session === null ||
    room.session.state.status.kind === "finished"
  ) {
    rt.sendRejected(
      connection,
      "not_allowed",
      "Undo and Redo are only available while the match is playing",
      room.session?.seq ?? 0,
      message.intentId,
    );
    return;
  }
  const outcome = await applyHistoryEnvelope(rt, room, {
    kind: message.type,
    intentId: message.intentId,
    expectedSeq: message.expectedSeq,
  });
  if (!outcome.ok) {
    rt.sendRejected(connection, outcome.code, outcome.message, outcome.seq, message.intentId);
  }
}
