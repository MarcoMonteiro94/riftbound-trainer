/**
 * Hub de espectadores por sala (F7 I9b): registo de sockets somente-leitura,
 * limite por sala, contagem em `RoomView`/presença e envio da projeção própria
 * (`projectSpectatorState`, `legal: []`, log com `seen: {}`).
 *
 * Os sockets de espectador ficam fora de `room.conns` e de `rt.clients`, então
 * nunca contam lotação, graça, timeout ou votos de rematch. O hub é criado por
 * `WeakMap` a partir do `RoomRuntime` (como o `QueueService`) para o handler
 * `hello action:"spectate"` e a extensão `extensions/spectator.ts` o
 * encontrarem sem alterar o núcleo congelado do refactor `#864`.
 */

import {
  projectSpectatorState,
  type CardDefinition,
  type CardDefinitionMap,
} from "@/lib/sim/engine";
import {
  PROTOCOL_VERSION,
  knownDefs,
  type MatchClocks,
  type MatchSession,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import type { RoomRuntime } from "./room-runtime";
import type { ActiveRoom, RoomConnection } from "./room-types";

/** Maximum number of spectator sockets attached to one room. */
export const MAX_SPECTATORS_PER_ROOM = 8;

/** Error message for read-only rejections (`not_allowed`). */
export const SPECTATOR_READ_ONLY_MESSAGE = "Spectators can only watch";

/** Error message when a room reached the spectator socket limit (`room_full`). */
export const SPECTATOR_ROOM_FULL_MESSAGE = "Room already has too many spectators";

const hubs = new WeakMap<RoomRuntime, SpectatorHub>();

/** Existing spectator hub for a runtime, if any. */
export function spectatorHubFor(rt: RoomRuntime): SpectatorHub | undefined {
  return hubs.get(rt);
}

/** Creates the spectator hub lazily on a runtime (handler and extension share it). */
export function ensureSpectatorHub(rt: RoomRuntime): SpectatorHub {
  const existing = hubs.get(rt);
  if (existing !== undefined) return existing;
  const hub = new SpectatorHub();
  hubs.set(rt, hub);
  return hub;
}

function addedDefs(
  snapshotDefs: CardDefinitionMap,
  previous: CardDefinitionMap,
): Record<string, CardDefinition> {
  const added: Record<string, CardDefinition> = {};
  for (const [defId, def] of Object.entries(snapshotDefs)) {
    if (previous[defId] === undefined) added[defId] = def;
  }
  return added;
}

export class SpectatorHub {
  private readonly bindings = new Map<RoomConnection, ActiveRoom>();
  private readonly rooms = new Map<ActiveRoom, Map<RoomConnection, CardDefinitionMap>>();

  /** Number of spectator sockets currently attached to `room`. */
  count(room: ActiveRoom): number {
    return this.rooms.get(room)?.size ?? 0;
  }

  /** The spectator sockets attached to `room`. */
  connections(room: ActiveRoom): RoomConnection[] {
    return [...(this.rooms.get(room)?.keys() ?? [])];
  }

  /** Whether `connection` is registered as a spectator in any room. */
  isSpectator(connection: RoomConnection): boolean {
    return this.bindings.has(connection);
  }

  /**
   * Whether a room accepts spectator sockets: `closed` rooms do not, and
   * neither does a best of 3 before it ends (#1487). A spectator sees both
   * decks, which would show the opponent the sideboard changes of a series.
   */
  canSpectate(room: ActiveRoom): boolean {
    const series = room.record.series;
    if (series !== undefined && (series.state === null || series.state.winner === null)) {
      return false;
    }
    return room.status !== "closed";
  }

  /**
   * Registers `connection` as a spectator of `room` (moving it out of a
   * previous room if needed). Returns `room_full` when the room is at its
   * spectator limit.
   */
  attach(
    rt: RoomRuntime,
    room: ActiveRoom,
    connection: RoomConnection,
  ): { readonly ok: true } | { readonly ok: false; readonly code: "room_full" } {
    const existing = this.bindings.get(connection);
    if (existing === room) {
      this.roomDefs(room).set(connection, {});
      return { ok: true };
    }
    if (this.count(room) >= MAX_SPECTATORS_PER_ROOM) {
      return { ok: false, code: "room_full" };
    }
    if (existing !== undefined) {
      this.remove(connection);
      rt.broadcastPresence(existing);
      rt.broadcastRoom(existing);
    }
    this.bindings.set(connection, room);
    this.roomDefs(room).set(connection, {});
    return { ok: true };
  }

  /** Removes a connection from the hub; returns the room it belonged to. */
  remove(connection: RoomConnection): ActiveRoom | undefined {
    const room = this.bindings.get(connection);
    if (room === undefined) return undefined;
    this.bindings.delete(connection);
    const map = this.rooms.get(room);
    if (map !== undefined) {
      map.delete(connection);
      if (map.size === 0) this.rooms.delete(room);
    }
    return room;
  }

  /** Drops and closes every spectator socket of a discarded room. */
  discard(room: ActiveRoom): void {
    const map = this.rooms.get(room);
    if (map === undefined) return;
    this.rooms.delete(room);
    for (const connection of [...map.keys()]) {
      this.bindings.delete(connection);
      try {
        connection.close(1000, "Room closed");
      } catch {
        // socket already closed
      }
    }
  }

  /** Sends the `welcome` (with the current spectator snapshot when a match exists). */
  sendWelcome(rt: RoomRuntime, room: ActiveRoom, connection: RoomConnection): void {
    const session = room.session;
    const snapshot = session === null ? undefined : this.snapshotFor(rt, room, session);
    if (snapshot !== undefined) this.roomDefs(room).set(connection, snapshot.defs);
    rt.send(connection, {
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "spectator",
      roomCode: room.record.code,
      room: rt.roomView(room, connection),
      ...(snapshot === undefined ? {} : { snapshot }),
    });
  }

  broadcastRoom(rt: RoomRuntime, room: ActiveRoom): void {
    const map = this.rooms.get(room);
    if (map === undefined) return;
    for (const connection of [...map.keys()]) {
      const view = rt.roomView(room, connection);
      rt.send(connection, { type: "room", v: PROTOCOL_VERSION, room: view });
    }
  }

  broadcastPresence(rt: RoomRuntime, room: ActiveRoom): void {
    const map = this.rooms.get(room);
    if (map === undefined) return;
    const presence = rt.presenceFor(room);
    for (const connection of [...map.keys()]) {
      rt.send(connection, { type: "presence", v: PROTOCOL_VERSION, presence });
    }
  }

  broadcastClocks(rt: RoomRuntime, room: ActiveRoom, clocks: MatchClocks): void {
    const map = this.rooms.get(room);
    if (map === undefined) return;
    for (const connection of [...map.keys()]) {
      rt.send(connection, { type: "clocks", v: PROTOCOL_VERSION, clocks });
    }
  }

  broadcastRematch(rt: RoomRuntime, room: ActiveRoom): void {
    const map = this.rooms.get(room);
    if (map === undefined) return;
    const rematch = { ...room.rematch, votes: [...room.rematch.votes] };
    for (const connection of [...map.keys()]) {
      rt.send(connection, { type: "rematch", v: PROTOCOL_VERSION, rematch });
    }
  }

  broadcastMatchStart(rt: RoomRuntime, room: ActiveRoom, session: MatchSession): void {
    const map = this.rooms.get(room);
    if (map === undefined || map.size === 0) return;
    const snapshot = this.snapshotFor(rt, room, session);
    const message: ServerMessage = {
      type: "matchStart",
      v: PROTOCOL_VERSION,
      snapshot,
    };
    for (const connection of [...map.keys()]) {
      map.set(connection, snapshot.defs);
      rt.send(connection, message);
    }
  }

  broadcastState(rt: RoomRuntime, room: ActiveRoom, session: MatchSession): void {
    const map = this.rooms.get(room);
    if (map === undefined || map.size === 0) return;
    const view = projectSpectatorState(session.state);
    const defs = knownDefs(view, session.defs, {});
    const entry = session.lastEntryForSpectator();
    const clocks = rt.clocks(room);
    const presence = rt.presenceFor(room);
    const rematch = { ...room.rematch, votes: [...room.rematch.votes] };
    for (const connection of [...map.keys()]) {
      const previous = map.get(connection) ?? {};
      map.set(connection, defs);
      rt.send(connection, {
        type: "state",
        v: PROTOCOL_VERSION,
        matchId: session.matchId,
        seq: session.seq,
        view,
        legal: [],
        defsAdded: addedDefs(defs, previous),
        entry,
        clocks,
        presence,
        rematch,
        history: session.historyView(),
        cosmetics: session.cosmetics(),
        altArt: session.spectatorAltArt(),
      });
    }
  }

  broadcastStateSync(rt: RoomRuntime, room: ActiveRoom, session: MatchSession): void {
    const map = this.rooms.get(room);
    if (map === undefined || map.size === 0) return;
    const snapshot = this.snapshotFor(rt, room, session);
    const message: ServerMessage = { type: "stateSync", v: PROTOCOL_VERSION, snapshot };
    for (const connection of [...map.keys()]) {
      map.set(connection, snapshot.defs);
      rt.send(connection, message);
    }
  }

  private roomDefs(room: ActiveRoom): Map<RoomConnection, CardDefinitionMap> {
    let map = this.rooms.get(room);
    if (map === undefined) {
      map = new Map();
      this.rooms.set(room, map);
    }
    return map;
  }

  private snapshotFor(rt: RoomRuntime, room: ActiveRoom, session: MatchSession): MatchSnapshot {
    return session.snapshotForSpectator({
      clocks: rt.clocks(room),
      presence: rt.presenceFor(room),
      rematch: { ...room.rematch, votes: [...room.rematch.votes] },
      practice: room.record.practice === true,
      mode: room.record.mode,
    });
  }
}
