/**
 * Handler de `leave` (F7 I7a; #949): sai da sala. Numa partida em curso remove
 * a conexão atual e atualiza presença/sala para o oponente sem destruir o
 * token do assento (o assento continua retomável por `resume`); quando o
 * último assento sai, a sala é abandonada com TTL curto (#946). No lobby antes
 * do Ready não há partida para preservar: o convidado (p2) liberta o assento
 * para outro convidado, e a saída do host (p1) encerra a sala e avisa quem
 * ficou, removendo o código.
 */

import type { RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";
import type { ActiveRoom } from "../room-types";
import { SEATS } from "../room-support";
import { cancelRematchVotesOnDeparture } from "./rematch";

function closeSocket(connection: RoomConnection, reason: string): void {
  try {
    connection.close(1000, reason);
  } catch {
    // socket already closed
  }
}

async function freeLobbyGuest(
  rt: RoomRuntime,
  connection: RoomConnection,
  room: ActiveRoom,
  seat: "p1" | "p2",
): Promise<void> {
  const nextSeats = { ...room.record.seats };
  delete nextSeats[seat];
  const nextSeatDecks = { ...room.record.seatDecks };
  delete nextSeatDecks[seat];
  const nextRecord: typeof room.record = {
    ...room.record,
    seats: nextSeats,
    seatDecks: Object.keys(nextSeatDecks).length === 0 ? undefined : nextSeatDecks,
  };
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
    rt.sendError(connection, "storage_error", "The room could not be updated");
    return;
  }
  rt.detachClient(connection);
  room.record = nextRecord;
  delete room.seats[seat];
  delete room.ready[seat];
  delete room.resolvedDecks[seat];
  delete room.invalidDecks[seat];
  delete room.sentDefs[seat];
  room.rematch = {
    status: room.rematch.status === "starting" ? "waiting" : "idle",
    votes: room.rematch.votes.filter((vote) => vote !== seat),
  };
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
  rt.notifySeatDisconnected(room, seat);
  rt.notifyConnectionClosed(connection);
  closeSocket(connection, "left");
}

async function closeLobbyRoom(
  rt: RoomRuntime,
  connection: RoomConnection,
  room: ActiveRoom,
  seat: "p1" | "p2",
): Promise<void> {
  rt.detachClient(connection);
  room.status = "closed";
  const now = rt.now();
  const closedRecord = { ...room.record, updatedAt: now, expiresAt: now };
  try {
    await rt.store.updateRoom(closedRecord);
    room.record = closedRecord;
  } catch (error) {
    rt.onError(error);
  }
  rt.roomsByCode.delete(room.record.code);

  // Tell whoever stayed (if anyone) that the room ended before tearing it down.
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
  rt.notifySeatDisconnected(room, seat);
  rt.notifyConnectionClosed(connection);

  const remaining: RoomConnection[] = [];
  for (const other of SEATS) {
    const conn = room.conns[other];
    if (conn === undefined) continue;
    remaining.push(conn);
    delete room.conns[other];
    rt.clients.delete(conn);
  }
  rt.notifyRoomDiscarded(room);
  for (const conn of remaining) {
    closeSocket(conn, "Room closed");
  }
  closeSocket(connection, "left");
}

export async function handleLeave(rt: RoomRuntime, connection: RoomConnection): Promise<void> {
  const binding = rt.requireBinding(connection);
  if (binding === null) return;
  const { room, seat } = binding;
  if (room.status === "lobby") {
    if (seat === "p2" && room.seats.p1 !== undefined) {
      await freeLobbyGuest(rt, connection, room, seat);
    } else {
      await closeLobbyRoom(rt, connection, room, seat);
    }
    return;
  }
  const detached = rt.detachClient(connection);
  if (detached !== null) {
    await rt.syncFinishedRoomExpiry(detached);
    const cancelled = await cancelRematchVotesOnDeparture(rt, detached);
    rt.broadcastPresence(detached);
    rt.broadcastRoom(detached);
    if (cancelled) rt.broadcastRematch(detached);
    rt.notifySeatDisconnected(detached, seat);
    rt.broadcastClocks(detached);
  }
  rt.notifyConnectionClosed(connection);
  closeSocket(connection, "left");
  if (detached !== null) await rt.abandonRoomIfEmpty(detached);
}
