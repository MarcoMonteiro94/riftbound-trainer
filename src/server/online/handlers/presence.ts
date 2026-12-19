/**
 * Handler de presença: remove o socket da sala, atualiza presença/sala e
 * avisa as extensões (graça de desconexão em I6b, limpeza de espectador em
 * I9b). A partida em si continua autoritativa no `MatchSession`.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

export function handleDisconnect(rt: RoomRuntime, connection: RoomConnection): void {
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
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
  rt.notifySeatDisconnected(room, seat);
  rt.notifyConnectionClosed(connection);
}
