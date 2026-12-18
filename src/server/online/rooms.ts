/**
 * Salas online por código e gestão de partidas (F7 I2, seções 5.2/6/8 de
 * docs/online-architecture.md).
 *
 * `RoomManager` é a camada de negócio entre o transporte WS e o
 * `MatchSession`/`OnlineStore`: create/join/resume por código, tokens de 32
 * bytes guardados só como hash SHA-256, presença, `ready` com starters
 * default (p1 Annie / p2 Garen), `welcome`/`room`/`matchStart`/`state`/
 * `rejected`/`presence` e broadcast montado separadamente por assento.
 *
 * Todas as operações de sala passam por uma fila serial (uma por vez), então
 * validar e aplicar um intent nunca corre com outro no mesmo processo.
 */

import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import {
  hashValue,
  type CardDefinitionMap,
  type GameConfigInput,
  type Seat,
} from "@/lib/sim/engine";
import {
  DeckChoiceError,
  MatchSession,
  PROTOCOL_VERSION,
  defaultClocks,
  idleRematch,
  resolveDeckChoice,
  type ClientMessage,
  type DeckChoice,
  type MatchClocks,
  type MatchProgress,
  type MatchSnapshot,
  type OnlineStore,
  type PresenceView,
  type RejectionCode,
  type RematchView,
  type ResolvedDeck,
  type RoomRecord,
  type RoomView,
  type ServerMessage,
  type SeatView,
  type TransportErrorCode,
} from "@/lib/sim/online";
import { MemoryOnlineStore } from "@/lib/sim/online";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const TOKEN_BYTES = 32;
const SEATS: readonly Seat[] = ["p1", "p2"];

/** One connected client socket as the manager sees it. */
export interface RoomConnection {
  readonly id: string;
  send(message: ServerMessage): void;
  close(code?: number, reason?: string): void;
}

export interface RoomManagerOptions {
  readonly store?: OnlineStore;
  readonly now?: () => number;
  readonly newToken?: () => string;
  readonly newCode?: () => string;
  readonly newMatchId?: () => string;
  readonly onError?: (error: unknown) => void;
}

interface SeatRuntime {
  readonly name: string;
  readonly tokenHash: string;
}

type RoomStatus = "lobby" | "playing" | "finished" | "closed";

interface ActiveRoom {
  record: RoomRecord;
  seats: Partial<Record<Seat, SeatRuntime>>;
  conns: Partial<Record<Seat, RoomConnection>>;
  ready: Partial<Record<Seat, boolean>>;
  resolvedDecks: Partial<Record<Seat, ResolvedDeck>>;
  seed: number | undefined;
  status: RoomStatus;
  session: MatchSession | null;
  sentDefs: Partial<Record<Seat, CardDefinitionMap>>;
  rematch: RematchView;
}

interface ClientBinding {
  readonly room: ActiveRoom;
  readonly seat: Seat;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function defaultNewToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

function defaultNewCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

function sameTokenHash(token: string, storedHash: string): boolean {
  const left = Buffer.from(hashToken(token), "hex");
  const right = Buffer.from(storedHash, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class RoomManager {
  private readonly store: OnlineStore;
  private readonly now: () => number;
  private readonly newToken: () => string;
  private readonly newCode: () => string;
  private readonly newMatchId: () => string;
  private readonly onError: (error: unknown) => void;
  private readonly roomsByCode = new Map<string, ActiveRoom>();
  private readonly clients = new Map<RoomConnection, ClientBinding>();
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: RoomManagerOptions = {}) {
    this.store = options.store ?? new MemoryOnlineStore();
    this.now = options.now ?? (() => Date.now());
    this.newToken = options.newToken ?? defaultNewToken;
    this.newCode = options.newCode ?? defaultNewCode;
    this.newMatchId = options.newMatchId ?? (() => randomUUID());
    this.onError = options.onError ?? ((error) => console.error("Online room error:", error));
  }

  /** Serializes every room operation so validate+apply is atomic per process. */
  handleMessage(connection: RoomConnection, message: ClientMessage): Promise<void> {
    return this.enqueue(async () => {
      try {
        await this.dispatch(connection, message);
      } catch (error) {
        this.onError(error);
        this.send(connection, {
          type: "error",
          v: PROTOCOL_VERSION,
          code: "internal_error",
          message: "Something went wrong on the server",
        });
      }
    });
  }

  handleDisconnect(connection: RoomConnection): Promise<void> {
    return this.enqueue(async () => {
      try {
        const binding = this.clients.get(connection);
        if (binding === undefined) return;
        this.clients.delete(connection);
        const { room, seat } = binding;
        if (room.conns[seat] !== connection) return;
        delete room.conns[seat];
        this.broadcastPresence(room);
        this.broadcastRoom(room);
      } catch (error) {
        this.onError(error);
      }
    });
  }

  /** Resolves after all queued work (tests and graceful shutdown). */
  async drain(): Promise<void> {
    await this.queue;
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async dispatch(connection: RoomConnection, message: ClientMessage): Promise<void> {
    switch (message.type) {
      case "hello":
        await this.handleHello(connection, message);
        return;
      case "deck":
        await this.handleDeck(connection, message.deck);
        return;
      case "ready":
        await this.handleReady(connection, message.ready);
        return;
      case "intent":
        await this.handleIntent(connection, message);
        return;
      case "ping":
        this.send(connection, {
          type: "pong",
          v: PROTOCOL_VERSION,
          nonce: message.nonce,
          now: this.now(),
        });
        return;
      case "rematch":
      case "leave":
      case "queue":
        this.sendError(connection, "not_allowed", "This action is not available yet");
        return;
      default: {
        const unreachable: never = message;
        void unreachable;
        this.sendError(connection, "invalid_message", "Unsupported message");
      }
    }
  }

  private send(connection: RoomConnection, message: ServerMessage): void {
    try {
      connection.send(message);
    } catch (error) {
      this.onError(error);
    }
  }

  private sendError(connection: RoomConnection, code: TransportErrorCode, message: string): void {
    this.send(connection, { type: "error", v: PROTOCOL_VERSION, code, message });
  }

  private sendRejected(
    connection: RoomConnection,
    code: RejectionCode,
    message: string,
    seq: number,
    intentId?: string,
  ): void {
    this.send(connection, {
      type: "rejected",
      v: PROTOCOL_VERSION,
      ...(intentId === undefined ? {} : { intentId }),
      code,
      message,
      seq,
    });
  }

  private bindingOf(connection: RoomConnection): ClientBinding | undefined {
    return this.clients.get(connection);
  }

  private requireBinding(
    connection: RoomConnection,
  ): { readonly room: ActiveRoom; readonly seat: Seat } | null {
    const binding = this.bindingOf(connection);
    if (binding === undefined) {
      this.sendError(connection, "unauthorized", "Join or resume a room first");
      return null;
    }
    return binding;
  }

  /** Removes a socket from its current seat/room without destroying the token. */
  private detachClient(connection: RoomConnection): ActiveRoom | null {
    const binding = this.clients.get(connection);
    if (binding === undefined) return null;
    this.clients.delete(connection);
    if (binding.room.conns[binding.seat] === connection) {
      delete binding.room.conns[binding.seat];
      return binding.room;
    }
    return null;
  }

  private bindClient(connection: RoomConnection, room: ActiveRoom, seat: Seat): void {
    this.clients.set(connection, { room, seat });
    room.conns[seat] = connection;
  }

  private findSeatByToken(room: ActiveRoom, token: string): Seat | null {
    for (const seat of SEATS) {
      const record = room.seats[seat];
      if (record !== undefined && sameTokenHash(token, record.tokenHash)) return seat;
    }
    return null;
  }

  private async resolveDeck(
    choice: DeckChoice,
    seat: Seat,
  ): Promise<
    | { readonly ok: true; readonly deck: ResolvedDeck }
    | { readonly ok: false; readonly message: string }
  > {
    try {
      const deckName =
        choice.kind === "list" ? (seat === "p1" ? "Player 1 deck" : "Player 2 deck") : undefined;
      const deck = await resolveDeckChoice(choice, {
        ...(deckName === undefined ? {} : { deckName }),
      });
      return { ok: true, deck };
    } catch (error) {
      if (error instanceof DeckChoiceError) return { ok: false, message: error.message };
      throw error;
    }
  }

  private defaultDeckChoice(seat: Seat): DeckChoice {
    return seat === "p1" ? { kind: "starter", id: "annie" } : { kind: "starter", id: "garen" };
  }

  private presenceFor(room: ActiveRoom): PresenceView {
    const seatPresence = (seat: Seat) => ({
      connected: room.conns[seat] !== undefined,
      name: room.seats[seat]?.name ?? (seat === "p1" ? "Player 1" : "Player 2"),
    });
    return {
      seats: { p1: seatPresence("p1"), p2: seatPresence("p2") },
      spectators: 0,
    };
  }

  private clocks(): MatchClocks {
    return defaultClocks();
  }

  private seatView(room: ActiveRoom, seat: Seat): SeatView | undefined {
    const record = room.seats[seat];
    if (record === undefined) return undefined;
    const deck = room.resolvedDecks[seat];
    return {
      seat,
      name: record.name,
      connected: room.conns[seat] !== undefined,
      ready: room.ready[seat] ?? false,
      ...(deck === undefined ? {} : { deck: deck.summary }),
    };
  }

  private roomView(room: ActiveRoom): RoomView {
    const seats: Partial<Record<Seat, SeatView>> = {};
    for (const seat of SEATS) {
      const view = this.seatView(room, seat);
      if (view !== undefined) seats[seat] = view;
    }
    return {
      code: room.record.code,
      hostSeat: room.record.hostSeat,
      status: room.status,
      ...(room.session !== null && room.seed !== undefined ? { seed: room.seed } : {}),
      seats,
      matchId: room.record.currentMatchId,
      rematch: { ...room.rematch, votes: [...room.rematch.votes] },
      spectatorCount: 0,
      canSpectate: false,
    };
  }

  private snapshotFor(room: ActiveRoom, seat: Seat): MatchSnapshot {
    if (room.session === null) throw new Error("Room has no active match");
    return room.session.snapshotFor(seat, {
      clocks: this.clocks(),
      presence: this.presenceFor(room),
      rematch: { ...room.rematch, votes: [...room.rematch.votes] },
    });
  }

  private broadcastRoom(room: ActiveRoom): void {
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.send(connection, {
        type: "room",
        v: PROTOCOL_VERSION,
        room: this.roomView(room),
      });
    }
  }

  private broadcastPresence(room: ActiveRoom): void {
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.send(connection, {
        type: "presence",
        v: PROTOCOL_VERSION,
        presence: this.presenceFor(room),
      });
    }
  }

  private async handleHello(
    connection: RoomConnection,
    message: Extract<ClientMessage, { type: "hello" }>,
  ): Promise<void> {
    switch (message.action) {
      case "create":
        await this.handleCreate(connection, message);
        return;
      case "join":
      case "resume":
        await this.handleJoinOrResume(connection, message);
        return;
      case "spectate":
        this.sendError(connection, "not_allowed", "Spectating is not available yet");
        return;
      default: {
        const unreachable: never = message.action;
        void unreachable;
        this.sendError(connection, "invalid_message", "Unsupported hello action");
      }
    }
  }

  private async handleCreate(
    connection: RoomConnection,
    message: Extract<ClientMessage, { type: "hello" }>,
  ): Promise<void> {
    let deck: ResolvedDeck | undefined;
    if (message.deck !== undefined) {
      const resolved = await this.resolveDeck(message.deck, "p1");
      if (!resolved.ok) {
        this.sendError(connection, "invalid_deck", resolved.message);
        return;
      }
      deck = resolved.deck;
    }

    const token = this.newToken();
    const tokenHash = hashToken(token);
    const name = message.name ?? "Player 1";
    let record: RoomRecord | null = null;
    for (let attempt = 0; attempt < 20 && record === null; attempt += 1) {
      const code = this.newCode();
      try {
        record = await this.store.createRoom({
          code,
          hostSeat: "p1",
          seats: { p1: { name, tokenHash } },
        });
      } catch (error) {
        if (messageOf(error).includes("already exists")) continue;
        throw error;
      }
    }
    if (record === null) throw new Error("Could not allocate a unique room code");

    const room: ActiveRoom = {
      record,
      seats: { p1: { name, tokenHash } },
      conns: {},
      ready: {},
      resolvedDecks: deck === undefined ? {} : { p1: deck },
      seed: message.seed,
      status: "lobby",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
    };
    this.roomsByCode.set(record.code, room);

    const previousRoom = this.detachClient(connection);
    if (previousRoom !== null) {
      this.broadcastPresence(previousRoom);
      this.broadcastRoom(previousRoom);
    }
    this.bindClient(connection, room, "p1");
    this.send(connection, {
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "player",
      seat: "p1",
      roomCode: room.record.code,
      token,
      room: this.roomView(room),
    });
  }

  private async handleJoinOrResume(
    connection: RoomConnection,
    message: Extract<ClientMessage, { type: "hello" }>,
  ): Promise<void> {
    const code = message.roomCode;
    if (code === undefined) {
      this.sendError(connection, "invalid_message", "A room code is required");
      return;
    }
    const room = await this.findRoom(code);
    if (room === null) {
      this.sendError(connection, "room_not_found", `Room ${code} was not found`);
      return;
    }

    if (message.token !== undefined) {
      const seat = this.findSeatByToken(room, message.token);
      if (seat === null) {
        this.sendError(connection, "unauthorized", "Invalid seat token");
        return;
      }
      await this.resumeSeat(connection, room, seat, message.token);
      return;
    }

    if (message.action === "resume") {
      this.sendError(connection, "unauthorized", "Resuming requires a seat token");
      return;
    }

    if (room.seats.p2 !== undefined) {
      this.sendError(connection, "room_full", "Room is full");
      return;
    }
    if (room.status !== "lobby") {
      this.sendError(connection, "room_full", "Room is already playing");
      return;
    }

    const token = this.newToken();
    const tokenHash = hashToken(token);
    const name = message.name ?? "Player 2";
    const seats = {
      ...room.seats,
      p2: { name, tokenHash },
    };
    room.seats = seats;
    room.record = {
      ...room.record,
      seats: {
        ...room.record.seats,
        p2: { name, tokenHash },
      },
    };
    await this.store.updateRoom(room.record);

    const previousRoom = this.detachClient(connection);
    if (previousRoom !== null) {
      this.broadcastPresence(previousRoom);
      this.broadcastRoom(previousRoom);
    }
    this.bindClient(connection, room, "p2");
    this.send(connection, {
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "player",
      seat: "p2",
      roomCode: room.record.code,
      token,
      room: this.roomView(room),
    });
    this.broadcastPresence(room);
    this.broadcastRoom(room);
  }

  private async resumeSeat(
    connection: RoomConnection,
    room: ActiveRoom,
    seat: Seat,
    token: string,
  ): Promise<void> {
    const previousBinding = this.bindingOf(connection);
    if (previousBinding !== undefined && previousBinding.room !== room) {
      const previousRoom = this.detachClient(connection);
      if (previousRoom !== null) {
        this.broadcastPresence(previousRoom);
        this.broadcastRoom(previousRoom);
      }
    }

    const old = room.conns[seat];
    if (old !== undefined && old !== connection) {
      this.clients.delete(old);
      delete room.conns[seat];
      try {
        old.close(4001, "replaced");
      } catch {
        // already closed
      }
    }
    this.clients.set(connection, { room, seat });
    room.conns[seat] = connection;

    const snapshot = room.session === null ? undefined : this.snapshotFor(room, seat);
    if (snapshot !== undefined) room.sentDefs[seat] = snapshot.defs;

    this.send(connection, {
      type: "welcome",
      v: PROTOCOL_VERSION,
      role: "player",
      seat,
      roomCode: room.record.code,
      token,
      room: this.roomView(room),
      ...(snapshot === undefined ? {} : { snapshot }),
    });
    this.broadcastPresence(room);
    this.broadcastRoom(room);
  }

  private async findRoom(code: string): Promise<ActiveRoom | null> {
    const active = this.roomsByCode.get(code);
    if (active !== undefined) return active;
    const record = await this.store.findRoomByCode(code);
    if (record === null) return null;
    const room: ActiveRoom = {
      record,
      seats: {
        ...(record.seats.p1 === undefined ? {} : { p1: record.seats.p1 }),
        ...(record.seats.p2 === undefined ? {} : { p2: record.seats.p2 }),
      },
      conns: {},
      ready: {},
      resolvedDecks: {},
      seed: undefined,
      status: record.currentMatchId === null ? "lobby" : "playing",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
    };
    this.roomsByCode.set(record.code, room);
    return room;
  }

  private async handleDeck(connection: RoomConnection, choice: DeckChoice): Promise<void> {
    const binding = this.requireBinding(connection);
    if (binding === null) return;
    const { room, seat } = binding;
    if (room.status !== "lobby") {
      this.sendError(connection, "not_allowed", "Decks can only be changed in the lobby");
      return;
    }
    const resolved = await this.resolveDeck(choice, seat);
    if (!resolved.ok) {
      this.sendError(connection, "invalid_deck", resolved.message);
      return;
    }
    room.resolvedDecks[seat] = resolved.deck;
    room.ready[seat] = false;
    this.broadcastRoom(room);
  }

  private async handleReady(connection: RoomConnection, ready: boolean): Promise<void> {
    const binding = this.requireBinding(connection);
    if (binding === null) return;
    const { room, seat } = binding;
    if (room.status !== "lobby") {
      this.sendError(connection, "not_allowed", "The match has already started");
      return;
    }
    if (ready) {
      if (room.resolvedDecks[seat] === undefined) {
        const resolved = await this.resolveDeck(this.defaultDeckChoice(seat), seat);
        if (!resolved.ok) {
          this.sendError(connection, "invalid_deck", resolved.message);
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
        await this.startMatch(room);
        return;
      }
    } else {
      room.ready[seat] = false;
    }
    this.broadcastRoom(room);
  }

  private async startMatch(room: ActiveRoom): Promise<void> {
    const p1 = room.resolvedDecks.p1;
    const p2 = room.resolvedDecks.p2;
    if (p1 === undefined || p2 === undefined) throw new Error("Both seats need a deck to start");
    const seed = room.seed ?? randomBytes(4).readUInt32BE(0);
    const config: GameConfigInput = {
      seed,
      mode: "duel",
      players: { p1: p1.config, p2: p2.config },
      setup: "interactive",
    };
    const defs: CardDefinitionMap = { ...p1.defs, ...p2.defs };
    const matchId = this.newMatchId();
    await this.store.createMatch({
      id: matchId,
      roomId: room.record.id,
      rematchOf: null,
      config,
      deckLists: { p1: p1.list, p2: p2.list },
      defsHash: hashValue(defs),
      createdAt: this.now(),
    });
    const session = MatchSession.fromConfig(
      config,
      defs,
      { p1: p1.list, p2: p2.list },
      { matchId },
    );
    room.session = session;
    room.seed = seed;
    room.status = "playing";
    room.sentDefs = {};
    room.rematch = idleRematch();
    room.record = { ...room.record, currentMatchId: matchId };
    await this.store.updateRoom(room.record);

    this.broadcastRoom(room);
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      const snapshot = this.snapshotFor(room, seat);
      room.sentDefs[seat] = snapshot.defs;
      this.send(connection, {
        type: "matchStart",
        v: PROTOCOL_VERSION,
        snapshot,
      });
    }
  }

  private async handleIntent(
    connection: RoomConnection,
    message: Extract<ClientMessage, { type: "intent" }>,
  ): Promise<void> {
    const binding = this.bindingOf(connection);
    if (binding === undefined) {
      this.sendError(connection, "unauthorized", "Join or resume a room first");
      return;
    }
    const { room, seat } = binding;
    const session = room.session;
    if (session === null) {
      this.sendRejected(connection, "not_ready", "The match has not started", 0, message.intentId);
      return;
    }

    const result = session.apply(seat, {
      intentId: message.intentId,
      expectedSeq: message.expectedSeq,
      intent: message.intent,
    });
    if (!result.ok) {
      this.sendRejected(connection, result.code, result.message, result.seq, message.intentId);
      return;
    }
    if (result.duplicate) return;

    const state = session.state;
    const finished = state.status.kind === "finished";
    const progress: MatchProgress & { readonly seq: number } = {
      seq: result.seq,
      status: finished ? "finished" : "playing",
      result: finished ? { winner: state.status.winner, reason: state.status.reason } : null,
      finalHash: finished ? session.stateHash() : null,
    };
    const intents = session.reconstructIntents();
    const applied = intents[intents.length - 1];
    if (applied === undefined) throw new Error("Applied intent was not recorded");
    const stored = await this.store.appendIntent(
      session.matchId,
      message.expectedSeq,
      applied,
      progress,
    );
    if (!stored) {
      this.sendRejected(
        connection,
        "storage_error",
        "The match could not be saved",
        state.seq,
        message.intentId,
      );
      return;
    }

    if (finished) room.status = "finished";
    for (const viewer of SEATS) {
      const viewerConnection = room.conns[viewer];
      if (viewerConnection === undefined) continue;
      this.send(viewerConnection, this.stateMessageFor(room, viewer, session));
    }
    if (finished) this.broadcastRoom(room);
  }

  private stateMessageFor(room: ActiveRoom, viewer: Seat, session: MatchSession): ServerMessage {
    const snapshot = this.snapshotFor(room, viewer);
    const previous = room.sentDefs[viewer] ?? {};
    const defsAdded: Record<string, (typeof snapshot.defs)[string]> = {};
    for (const [defId, def] of Object.entries(snapshot.defs)) {
      if (previous[defId] === undefined) defsAdded[defId] = def;
    }
    room.sentDefs[viewer] = snapshot.defs;
    const entry =
      snapshot.log[snapshot.log.length - 1] ?? session.entryFor(viewer, snapshot.log.length - 1);
    return {
      type: "state",
      v: PROTOCOL_VERSION,
      matchId: session.matchId,
      seq: snapshot.seq,
      view: snapshot.view,
      legal: snapshot.legal,
      defsAdded,
      entry,
      clocks: snapshot.clocks,
      presence: snapshot.presence,
      rematch: snapshot.rematch,
    };
  }
}
