/**
 * Handler de `leave` (F7 I7a): sai da sala sem destruir o token do assento.
 * Remove a conexão atual, atualiza presença/sala para o oponente e desliga o
 * socket; o assento continua retomável por `resume` com o mesmo token e a
 * sala/partida permanecem intactas para rematch.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";
import { cancelRematchVotesOnDeparture } from "./rematch";

export async function handleLeave(rt: RoomRuntime, connection: RoomConnection): Promise<void> {
  const binding = rt.requireBinding(connection);
  if (binding === null) return;
  const room = rt.detachClient(connection);
  if (room !== null) {
    const cancelled = await cancelRematchVotesOnDeparture(rt, room);
    rt.broadcastPresence(room);
    rt.broadcastRoom(room);
    if (cancelled) rt.broadcastRematch(room);
    rt.notifySeatDisconnected(room, binding.seat);
  }
  rt.notifyConnectionClosed(connection);
  try {
    connection.close(1000, "left");
  } catch {
    // socket already closed
  }
}
