/**
 * Handler de presença: remove o socket da sala, atualiza presença/sala e
 * avisa as extensões (graça de desconexão em I6b, limpeza de espectador em
 * I9b). A partida em si continua autoritativa no `MatchSession`.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";
import { cancelRematchVotesOnDeparture } from "./rematch";

export async function handleDisconnect(rt: RoomRuntime, connection: RoomConnection): Promise<void> {
  const binding = rt.bindingOf(connection);
  if (binding === undefined) {
    rt.notifyConnectionClosed(connection);
    return;
  }
  rt.clients.delete(connection);
  const { room, seat } = binding;
  if (room.conns[seat] !== connection) {
    rt.notifyConnectionClosed(connection);
    return;
  }
  delete room.conns[seat];
  await rt.syncFinishedRoomExpiry(room);
  const cancelled = await cancelRematchVotesOnDeparture(rt, room);
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
  if (cancelled) rt.broadcastRematch(room);
  rt.notifySeatDisconnected(room, seat);
  rt.broadcastClocks(room);
  rt.notifyConnectionClosed(connection);
  await rt.releaseIdleRoom(room);
}
