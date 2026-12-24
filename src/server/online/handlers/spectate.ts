/**
 * Handler de `hello action:"spectate"` (F7 I9b): entra na sala como
 * espectador sem token e sem ocupar assento. Recebe `welcome` com o papel
 * `spectator` e o snapshot atual da projeção de espectador quando a partida
 * já existe; a extensão `spectator` cuida dos broadcasts e da rejeição de
 * ações de jogador.
 */

import { ReplayDriftError, type ClientMessage } from "@/lib/sim/online";
import { sendSeries } from "../series";
import { ensureSpectatorHub, SPECTATOR_ROOM_FULL_MESSAGE } from "../spectator-hub";
import type { ActiveRoom, RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

type HelloMessage = Extract<ClientMessage, { type: "hello" }>;

export async function handleSpectate(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: HelloMessage,
): Promise<void> {
  if (rt.bindingOf(connection) !== undefined) {
    rt.sendError(connection, "not_allowed", "Leave your seat before spectating");
    return;
  }
  const code = message.roomCode;
  if (code === undefined) {
    rt.sendError(connection, "invalid_message", "A room code is required");
    return;
  }
  let room: ActiveRoom | null;
  try {
    room = await rt.findRoom(code);
  } catch (error) {
    if (error instanceof ReplayDriftError) {
      rt.sendError(connection, "replay_drift", error.message);
      return;
    }
    rt.onError(error);
    rt.sendError(connection, "storage_error", "The room could not be loaded");
    return;
  }
  if (room === null) {
    rt.sendError(connection, "room_not_found", `Room ${code} was not found`);
    return;
  }
  if (room.status === "closed") {
    rt.sendError(connection, "room_not_found", `Room ${code} was not found`);
    return;
  }
  const hub = ensureSpectatorHub(rt);
  if (!hub.canSpectate(room)) {
    rt.sendError(connection, "not_allowed", "This best of 3 can be watched after it ends");
    return;
  }
  const attached = hub.attach(rt, room, connection);
  if (!attached.ok) {
    rt.sendError(connection, "room_full", SPECTATOR_ROOM_FULL_MESSAGE);
    return;
  }
  hub.sendWelcome(rt, room, connection);
  sendSeries(rt, room, connection, null);
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
}
