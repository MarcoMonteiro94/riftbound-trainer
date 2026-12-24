/**
 * Handlers de ciclo de vida da sala (F7 I2/I5): `hello` create/join/resume,
 * `deck`, `ready` e `ping`. Toda validação/efeito é delegado ao
 * `RoomRuntime`; `startMatch` vive em `room-match.ts`.
 */

import { idleRematch, PROTOCOL_VERSION, ReplayDriftError } from "@/lib/sim/online";
import type { ClientMessage, ResolvedDeck, RoomRecord } from "@/lib/sim/online";
import { startMatch } from "../room-match";
import { sendSeries } from "../series";
import { hashToken, messageOf, resolveSeatName, snapshotFromResolved } from "../room-support";
import type { ActiveRoom, RoomConnection } from "../room-types";
import type { RoomRuntime } from "../room-runtime";

type HelloMessage = Extract<ClientMessage, { type: "hello" }>;
type DeckMessage = Extract<ClientMessage, { type: "deck" }>;
type ReadyMessage = Extract<ClientMessage, { type: "ready" }>;
type PingMessage = Extract<ClientMessage, { type: "ping" }>;

const RELOAD_FOR_SERIES = "This room plays best of 3. Reload the page to join.";

export async function handleCreate(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: HelloMessage,
): Promise<void> {
  const bestOf3 = message.bestOf === 3;
  if (bestOf3 && (connection.series !== true || message.practice === true)) {
    rt.sendError(
      connection,
      "not_allowed",
      message.practice === true
        ? "Practice rooms are single games"
        : "Reload the page to play best of 3",
    );
    return;
  }
  let deck: ResolvedDeck | undefined;
  if (message.deck !== undefined) {
    const resolved = await rt.resolveDeck(message.deck, "p1", connection.accountId);
    if (!resolved.ok) {
      rt.sendDeckError(connection, resolved.message, resolved.issues);
      return;
    }
    deck = resolved.deck;
  }

  const token = rt.newToken();
  const tokenHash = hashToken(token);
  const name = resolveSeatName(message.name, connection.displayName) ?? "Player 1";
  const accountId = connection.accountId;
  const p1Seat = { name, tokenHash, ...(accountId === undefined ? {} : { accountId }) };
  let record: RoomRecord | null = null;
  for (let attempt = 0; attempt < 20 && record === null; attempt += 1) {
    const code = rt.newCode();
    try {
      record = await rt.store.createRoom({
        code,
        hostSeat: "p1",
        seats: { p1: p1Seat },
        ...(deck === undefined ? {} : { seatDecks: { p1: snapshotFromResolved(deck) } }),
        practice: message.practice === true,
        mode: "casual",
        ...(bestOf3 ? { series: { bestOf: 3, state: null } as const } : {}),
      });
    } catch (error) {
      if (messageOf(error).includes("already exists")) continue;
      rt.onError(error);
      rt.sendError(connection, "storage_error", "The room could not be saved");
      return;
    }
  }
  if (record === null) {
    rt.sendError(connection, "storage_error", "Could not allocate a unique room code");
    return;
  }

  const room: ActiveRoom = {
    record,
    seats: { p1: p1Seat },
    conns: {},
    ready: {},
    resolvedDecks: deck === undefined ? {} : { p1: deck },
    invalidDecks: {},
    seed: message.seed,
    status: "lobby",
    session: null,
    sentDefs: {},
    rematch: idleRematch(),
  };
  rt.roomsByCode.set(record.code, room);

  await rt.detachPreviousRoom(connection);
  rt.bindClient(connection, room, "p1");
  rt.send(connection, {
    type: "welcome",
    v: PROTOCOL_VERSION,
    role: "player",
    seat: "p1",
    roomCode: room.record.code,
    token,
    room: rt.roomView(room, connection),
  });
  await rt.notifyRoomCreated(room);
  rt.notifySeatConnected(room, "p1");
}

export async function handleJoinOrResume(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: HelloMessage,
): Promise<void> {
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

  // A player's page must be able to show the series; spectators only see games.
  if (room.record.series !== undefined && connection.series !== true) {
    rt.sendError(connection, "not_allowed", RELOAD_FOR_SERIES);
    return;
  }

  if (message.token !== undefined) {
    const seat = rt.findSeatByToken(room, message.token);
    if (seat === null) {
      rt.sendError(connection, "unauthorized", "Invalid seat token");
      return;
    }
    await resumeSeat(rt, connection, room, seat, message.token);
    return;
  }

  if (message.action === "resume") {
    rt.sendError(connection, "unauthorized", "Resuming requires a seat token");
    return;
  }

  if (room.seats.p2 !== undefined) {
    rt.sendError(connection, "room_full", "Room is full");
    return;
  }
  if (room.status !== "lobby") {
    rt.sendError(connection, "room_full", "Room is already playing");
    return;
  }

  let deck: ResolvedDeck | undefined;
  if (message.deck !== undefined) {
    const resolved = await rt.resolveDeck(message.deck, "p2", connection.accountId);
    if (!resolved.ok) {
      rt.sendDeckError(connection, resolved.message, resolved.issues);
      return;
    }
    deck = resolved.deck;
  }

  const token = rt.newToken();
  const tokenHash = hashToken(token);
  const name = resolveSeatName(message.name, connection.displayName) ?? "Player 2";
  const accountId = connection.accountId;
  const p2Seat = { name, tokenHash, ...(accountId === undefined ? {} : { accountId }) };
  const nextRecord: RoomRecord = {
    ...room.record,
    seats: {
      ...room.record.seats,
      p2: p2Seat,
    },
    ...(deck === undefined
      ? {}
      : { seatDecks: { ...room.record.seatDecks, p2: snapshotFromResolved(deck) } }),
  };
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
    rt.sendError(connection, "storage_error", "The room could not be updated");
    return;
  }
  room.seats = { ...room.seats, p2: p2Seat };
  room.record = nextRecord;
  if (deck !== undefined) {
    room.resolvedDecks.p2 = deck;
    delete room.invalidDecks.p2;
  }

  await rt.detachPreviousRoom(connection);
  rt.bindClient(connection, room, "p2");
  await rt.restoreIdleRoomExpiry(room);
  rt.send(connection, {
    type: "welcome",
    v: PROTOCOL_VERSION,
    role: "player",
    seat: "p2",
    roomCode: room.record.code,
    token,
    room: rt.roomView(room, connection),
  });
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
  rt.notifySeatConnected(room, "p2");
}

async function resumeSeat(
  rt: RoomRuntime,
  connection: RoomConnection,
  room: ActiveRoom,
  seat: "p1" | "p2",
  token: string,
): Promise<void> {
  // #1174: a conta dona do assento é checada antes de qualquer efeito colateral
  // (detach/close 4001). Um token de outra conta rejeita sem derrubar a conexão legítima.
  const existingSeat = room.seats[seat];
  if (
    existingSeat !== undefined &&
    existingSeat.accountId !== undefined &&
    connection.accountId !== undefined &&
    existingSeat.accountId !== connection.accountId
  ) {
    rt.sendError(connection, "unauthorized", "Seat belongs to another account");
    return;
  }

  const previousBinding = rt.bindingOf(connection);
  if (previousBinding !== undefined && previousBinding.room !== room) {
    await rt.detachPreviousRoom(connection);
  }

  const old = room.conns[seat];
  if (old !== undefined && old !== connection) {
    rt.clients.delete(old);
    delete room.conns[seat];
    try {
      old.close(4001, "replaced");
    } catch {
      // already closed
    }
  }
  if (
    existingSeat !== undefined &&
    existingSeat.accountId === undefined &&
    connection.accountId !== undefined
  ) {
    const updatedSeat = { ...existingSeat, accountId: connection.accountId };
    const recordSeat = room.record.seats[seat];
    const nextRecord: RoomRecord = {
      ...room.record,
      seats: {
        ...room.record.seats,
        [seat]:
          recordSeat === undefined
            ? updatedSeat
            : { ...recordSeat, accountId: connection.accountId },
      },
    };
    try {
      await rt.store.updateRoom(nextRecord);
      room.record = nextRecord;
      room.seats = { ...room.seats, [seat]: updatedSeat };
    } catch (error) {
      rt.onError(error);
    }
  }
  rt.bindClient(connection, room, seat);
  await rt.restoreIdleRoomExpiry(room);
  await rt.syncFinishedRoomExpiry(room, { extendShort: false });
  rt.notifySeatConnected(room, seat);

  const snapshot = room.session === null ? undefined : rt.snapshotFor(room, seat);
  if (snapshot !== undefined) room.sentDefs[seat] = snapshot.defs;

  rt.send(connection, {
    type: "welcome",
    v: PROTOCOL_VERSION,
    role: "player",
    seat,
    roomCode: room.record.code,
    token,
    room: rt.roomView(room, connection),
    ...(snapshot === undefined ? {} : { snapshot }),
  });
  sendSeries(rt, room, connection, seat);
  rt.broadcastPresence(room);
  rt.broadcastRoom(room);
  rt.broadcastClocks(room);
}

async function persistSeatDecks(
  rt: RoomRuntime,
  connection: RoomConnection,
  room: ActiveRoom,
  nextSeatDecks: RoomRecord["seatDecks"],
): Promise<boolean> {
  const nextRecord: RoomRecord = { ...room.record, seatDecks: nextSeatDecks };
  try {
    await rt.store.updateRoom(nextRecord);
  } catch (error) {
    rt.onError(error);
    rt.sendError(connection, "storage_error", "The room could not be updated");
    return false;
  }
  room.record = nextRecord;
  return true;
}

export async function handleDeck(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: DeckMessage,
): Promise<void> {
  const binding = rt.requireBinding(connection);
  if (binding === null) return;
  const { room, seat } = binding;
  if (room.status !== "lobby") {
    rt.sendError(connection, "not_allowed", "Decks can only be changed in the lobby");
    return;
  }
  const resolved = await rt.resolveDeck(
    message.deck,
    seat,
    room.seats[seat]?.accountId ?? connection.accountId,
  );
  if (!resolved.ok) {
    const nextSeatDecks = { ...room.record.seatDecks };
    delete nextSeatDecks[seat];
    const stored = await persistSeatDecks(
      rt,
      connection,
      room,
      Object.keys(nextSeatDecks).length === 0 ? undefined : nextSeatDecks,
    );
    if (!stored) return;
    delete room.resolvedDecks[seat];
    room.invalidDecks[seat] = { message: resolved.message, issues: resolved.issues };
    room.ready[seat] = false;
    rt.broadcastRoom(room);
    rt.sendDeckError(connection, resolved.message, resolved.issues);
    return;
  }
  const nextSeatDecks = { ...room.record.seatDecks, [seat]: snapshotFromResolved(resolved.deck) };
  if (!(await persistSeatDecks(rt, connection, room, nextSeatDecks))) return;
  delete room.invalidDecks[seat];
  room.resolvedDecks[seat] = resolved.deck;
  room.ready[seat] = false;
  rt.broadcastRoom(room);
}

export async function handleReady(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: ReadyMessage,
): Promise<void> {
  const binding = rt.requireBinding(connection);
  if (binding === null) return;
  const { room, seat } = binding;
  if (room.status !== "lobby") {
    rt.sendError(connection, "not_allowed", "The match has already started");
    return;
  }
  if (message.ready) {
    const invalid = room.invalidDecks[seat];
    if (invalid !== undefined) {
      rt.sendDeckError(connection, invalid.message, invalid.issues);
      return;
    }
    if (room.resolvedDecks[seat] === undefined) {
      if (room.rehydrated === true) {
        // A rehydrated room must not silently fall back to the wrong starter (#1119).
        rt.sendError(
          connection,
          "invalid_deck",
          "Your saved deck could not be restored. Choose a deck again.",
        );
        return;
      }
      const resolved = await rt.resolveDeck(
        rt.defaultDeckChoice(seat),
        seat,
        room.seats[seat]?.accountId ?? connection.accountId,
      );
      if (!resolved.ok) {
        rt.sendDeckError(connection, resolved.message, resolved.issues);
        return;
      }
      room.resolvedDecks[seat] = resolved.deck;
    }
    room.ready[seat] = true;
    if (
      room.seats.p1 !== undefined &&
      room.seats.p2 !== undefined &&
      room.ready.p1 &&
      room.ready.p2
    ) {
      try {
        await startMatch(rt, room);
      } catch (error) {
        room.ready[seat] = false;
        rt.onError(error);
        rt.sendError(connection, "storage_error", "The match could not be started");
        return;
      }
      return;
    }
  } else {
    room.ready[seat] = false;
  }
  rt.broadcastRoom(room);
}

export function handlePing(
  rt: RoomRuntime,
  connection: RoomConnection,
  message: PingMessage,
): void {
  rt.send(connection, {
    type: "pong",
    v: PROTOCOL_VERSION,
    nonce: message.nonce,
    now: rt.now(),
  });
}
