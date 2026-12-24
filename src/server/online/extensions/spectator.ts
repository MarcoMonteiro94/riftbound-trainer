/**
 * Extensão I9b: sockets de espectador por sala (F7 D10, §17.2 de
 * docs/online-architecture.md). Mantém a contagem em `RoomView`/presença,
 * rejeita ações de jogador com `not_allowed`, transmite `state`/`matchStart`/
 * `room`/`rematch`/`presence` na projeção de espectador e limpa o registo
 * quando o socket fecha, a sala é descartada ou o socket vira assento.
 */

import type { ClientMessage } from "@/lib/sim/online";
import { ensureSpectatorHub, SPECTATOR_READ_ONLY_MESSAGE } from "../spectator-hub";
import type { RoomRuntime } from "../room-runtime";
import type { RoomExtension } from "./types";

type MessageType = ClientMessage["type"];

const READ_ONLY_MESSAGES: ReadonlySet<MessageType> = new Set<MessageType>([
  "intent",
  "deck",
  "ready",
  "rematch",
  "leave",
  "queue",
  "undo",
  "redo",
  "seriesReady",
  "seriesUnready",
  "seriesConcede",
]);

export function createSpectatorExtension(rt: RoomRuntime): RoomExtension {
  const hub = ensureSpectatorHub(rt);
  return {
    name: "spectator",
    decorateRoomView(room, base) {
      return {
        ...base,
        canSpectate: hub.canSpectate(room),
        spectatorCount: hub.count(room),
      };
    },
    decoratePresence(room, base) {
      return { ...base, spectators: hub.count(room) };
    },
    onBeforeMessage(connection, message) {
      if (!hub.isSpectator(connection)) return false;
      if (!READ_ONLY_MESSAGES.has(message.type)) return false;
      rt.sendError(connection, "not_allowed", SPECTATOR_READ_ONLY_MESSAGE);
      return true;
    },
    onRoomBroadcast(room) {
      hub.broadcastRoom(rt, room);
    },
    onPresenceBroadcast(room) {
      hub.broadcastPresence(rt, room);
    },
    onClocksBroadcast(room, clocks) {
      hub.broadcastClocks(rt, room, clocks);
    },
    onRematchBroadcast(room) {
      hub.broadcastRematch(rt, room);
    },
    onMatchStarted(room, session) {
      hub.broadcastMatchStart(rt, room, session);
    },
    onStateCommitted(room, info) {
      hub.broadcastState(rt, room, info.session);
    },
    onStateSynced(room, session) {
      hub.broadcastStateSync(rt, room, session);
    },
    onConnectionClosed(connection) {
      const room = hub.remove(connection);
      if (room === undefined) return;
      rt.broadcastPresence(room);
      rt.broadcastRoom(room);
      void rt
        .enqueueRoom(room, async () => {
          await rt.releaseIdleRoom(room);
        })
        .catch((error: unknown) => rt.onError(error));
    },
    onRoomDiscarded(room) {
      hub.discard(room);
    },
    onSeatConnected(room, seat) {
      const connection = room.conns[seat];
      if (connection === undefined) return;
      const oldRoom = hub.remove(connection);
      if (oldRoom === undefined) return;
      rt.broadcastPresence(oldRoom);
      rt.broadcastRoom(oldRoom);
    },
  };
}
