/**
 * Núcleo de estado e operações compartilhadas das salas online (F7 I2/I3,
 * seções 5.2/6/8 de docs/online-architecture.md).
 *
 * `RoomRuntime` guarda o mapa de salas/conexões, as filas por sala (com
 * yield ao event loop entre tarefas) e os helpers que os handlers
 * (`handlers/`), a partida (`room-match.ts`) e as extensões (`extensions/`)
 * usam. O `RoomManager` em `rooms.ts` fica só como fachada do transporte e do
 * sweep.
 */

import { randomUUID } from "node:crypto";
import { getCardCatalog, type DeckIssue } from "@/lib/sim/cards";
import type { AccessTokenVerifier } from "./identity";
import type { Seat } from "@/lib/sim/engine";
import {
  DEFAULT_ABANDONED_ROOM_TTL_MS,
  DEFAULT_FINISHED_ROOM_TTL_MS,
  DEFAULT_ROOM_TTL_MS,
  DEFAULT_TIMEOUT_POLICY,
  DeckChoiceError,
  MatchSession,
  MemoryOnlineStore,
  PROTOCOL_VERSION,
  ReplayDriftError,
  defaultClocks,
  idleRematch,
  rankedResultForSeat,
  resolveDeckChoice,
  seasonFor,
  type ClientMessage,
  type DeckChoice,
  type GetSavedDeck,
  type MatchClocks,
  type MatchSnapshot,
  type OnlineStore,
  type PresenceView,
  type RejectionCode,
  type ResolvedDeck,
  type RankedProfile,
  type RankedResultView,
  type RoomRecord,
  type RoomView,
  type SeatView,
  type ServerMessage,
  type TransportErrorCode,
} from "@/lib/sim/online";
import { normalizeSeatCosmetics } from "@/lib/cosmetics";
import { createRoomExtensions } from "./extensions";
import { PersonaProfiles } from "./persona-profiles";
import { DEFAULT_SERIES_SIDEBOARD_MS, reconcileLoadedSeries } from "./series";
import { processSearchQueue, type SearchQueue } from "./search-queue";
import {
  DEFAULT_PERSONA_PLAYER,
  DEFAULT_PERSONA_SETTINGS,
  type PersonaPlayer,
  type PersonaSettings,
} from "./personas";
import type { MatchFinishedInfo, RoomExtension, StateCommittedInfo } from "./extensions/types";
import type { OnlineLogger } from "./log";
import {
  SEATS,
  defaultNewCode,
  defaultNewToken,
  defaultSchedule,
  reconstructDefs,
  resolvedFromMatch,
  resolvedFromSnapshot,
  sameTokenHash,
} from "./room-support";
import type {
  ActiveRoom,
  ClientBinding,
  PersonaActionSample,
  RoomConnection,
  RoomManagerOptions,
  RoomScheduleHandle,
  RoomScheduler,
} from "./room-types";

/**
 * A stored match could not be rebuilt when its room is rehydrated (#1468):
 * a missing row or rules/cards that no longer replay the saved log. Errors
 * reading the store are left unwrapped, so a database outage never discards a
 * table.
 */
export class RoomRestoreError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "RoomRestoreError";
  }
}

export class RoomRuntime {
  readonly store: OnlineStore;
  readonly now: () => number;
  readonly newToken: () => string;
  readonly newCode: () => string;
  readonly newMatchId: () => string;
  readonly onError: (error: unknown) => void;
  readonly logger: OnlineLogger;
  readonly actionTimeoutMs: number;
  readonly disconnectGraceMs: number;
  readonly roomTtlMs: number;
  readonly finishedRoomTtlMs: number;
  readonly abandonedRoomTtlMs: number;
  /** Best of 3 (#1487): sideboarding window between games. */
  readonly seriesSideboardMs: number;
  /** Best of 3 (#1487): every Ranked queue ticket is a series. Off by default. */
  readonly rankedBestOf3: boolean;
  readonly getSavedDeck: GetSavedDeck | undefined;
  readonly verifyAccessToken: AccessTokenVerifier | undefined;
  readonly personaSettings: PersonaSettings;
  readonly personaPlayer: PersonaPlayer;
  readonly onPersonaAction: ((sample: PersonaActionSample) => void) | undefined;
  /** Busca fatiada das personas: uma por vez no processo (#1318). */
  readonly personaSearch: SearchQueue;
  /** Versão atual, prática e troca de deck, sempre entre partidas (#1318). */
  readonly personaProfiles: PersonaProfiles;
  private readonly matchFinishedListeners = new Set<(room: ActiveRoom) => void>();
  readonly roomsByCode = new Map<string, ActiveRoom>();
  readonly clients = new Map<RoomConnection, ClientBinding>();
  readonly extensions: readonly RoomExtension[];
  private readonly scheduleTimer: RoomScheduler;
  private controlQueue: Promise<unknown> = Promise.resolve();
  private readonly roomQueues = new Map<string, Promise<unknown>>();
  /** Códigos de salas com TTL curto por ociosidade; sobrevive ao drop/rehydrate da memória. */
  private readonly shortenedIdleRooms = new Set<string>();
  private pendingTasks = 0;

  constructor(options: RoomManagerOptions = {}) {
    this.store = options.store ?? new MemoryOnlineStore();
    this.now = options.now ?? (() => Date.now());
    this.newToken = options.newToken ?? defaultNewToken;
    this.newCode = options.newCode ?? defaultNewCode;
    this.newMatchId = options.newMatchId ?? (() => randomUUID());
    this.onError = options.onError ?? ((error) => console.error("Online room error:", error));
    this.logger = options.logger ?? { info: () => {}, warn: () => {}, error: () => {} };
    this.actionTimeoutMs = options.actionTimeoutMs ?? DEFAULT_TIMEOUT_POLICY.actionTimeoutMs;
    this.disconnectGraceMs = options.disconnectGraceMs ?? DEFAULT_TIMEOUT_POLICY.disconnectGraceMs;
    this.roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
    this.finishedRoomTtlMs = options.finishedRoomTtlMs ?? DEFAULT_FINISHED_ROOM_TTL_MS;
    this.abandonedRoomTtlMs = options.abandonedRoomTtlMs ?? DEFAULT_ABANDONED_ROOM_TTL_MS;
    this.seriesSideboardMs = options.seriesSideboardMs ?? DEFAULT_SERIES_SIDEBOARD_MS;
    this.rankedBestOf3 = options.rankedBestOf3 === true;
    this.getSavedDeck = options.getSavedDeck;
    this.verifyAccessToken = options.verifyAccessToken;
    this.personaSettings = { ...DEFAULT_PERSONA_SETTINGS, ...(options.persona ?? {}) };
    this.personaPlayer = options.personaPlayer ?? DEFAULT_PERSONA_PLAYER;
    this.onPersonaAction = options.onPersonaAction;
    this.personaSearch = options.personaSearch ?? processSearchQueue;
    this.personaProfiles = new PersonaProfiles({
      store: this.store,
      now: this.now,
      schedule: (callback, ms) => this.schedule(callback, ms),
      logger: this.logger,
      onError: this.onError,
    });
    this.scheduleTimer = options.schedule ?? defaultSchedule;
    this.extensions = createRoomExtensions(this);
  }

  schedule(callback: () => void, ms: number): RoomScheduleHandle {
    return this.scheduleTimer(callback, ms);
  }

  /** Room-less control work (queue, unbind, tests); yields to the event loop between tasks. */
  enqueue<T>(task: () => Promise<T>): Promise<T> {
    return this.enqueueOnKey(null, task);
  }

  /** Per-room serial queue: rooms never block each other and each task yields to I/O. */
  enqueueRoom<T>(room: ActiveRoom | string, task: () => Promise<T>): Promise<T> {
    const code = typeof room === "string" ? room : room.record.code;
    return this.enqueueOnKey(code, task);
  }

  private readonly yieldWaiters: (() => void)[] = [];
  private yieldScheduled = false;

  /**
   * Releases one queued task per timer turn. Only one timer is armed at a
   * time and the next is scheduled from inside the callback, so Node returns
   * to the poll phase (pings, new sockets, frames) between tasks instead of
   * running every ready room back-to-back in one phase.
   */
  private yieldToEventLoop(): Promise<void> {
    return new Promise((resolve) => {
      this.yieldWaiters.push(resolve);
      if (!this.yieldScheduled) {
        this.yieldScheduled = true;
        setTimeout(() => this.releaseYield(), 0);
      }
    });
  }

  private releaseYield(): void {
    const next = this.yieldWaiters.shift();
    if (this.yieldWaiters.length > 0) {
      setTimeout(() => this.releaseYield(), 0);
    } else {
      this.yieldScheduled = false;
    }
    next?.();
  }

  private enqueueOnKey<T>(key: string | null, task: () => Promise<T>): Promise<T> {
    this.pendingTasks += 1;
    const previous =
      key === null ? this.controlQueue : (this.roomQueues.get(key) ?? Promise.resolve());
    const start = () => this.yieldToEventLoop().then(task);
    const run = previous.then(start, start);
    const tail = run.then(
      () => {
        this.pendingTasks -= 1;
      },
      () => {
        this.pendingTasks -= 1;
      },
    );
    if (key === null) {
      this.controlQueue = tail;
    } else {
      this.roomQueues.set(key, tail);
      void tail.then(() => {
        if (this.roomQueues.get(key) === tail) this.roomQueues.delete(key);
      });
    }
    return run;
  }

  /**
   * Trabalho fora das filas (a busca de uma persona), para `drain` e o
   * desligamento esperarem por ele.
   */
  trackBackground(work: Promise<unknown>): void {
    this.pendingTasks += 1;
    void work
      .catch((error: unknown) => this.onError(error))
      .finally(() => {
        this.pendingTasks -= 1;
      });
  }

  async drain(): Promise<void> {
    while (this.pendingTasks > 0) {
      const work = [this.controlQueue, ...this.roomQueues.values()];
      await Promise.all(work);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  /**
   * Deletes expired rooms/matches from the store and drops them from memory.
   * A lobby with an active seat connection (#1175) and a match being played by
   * a persona (#1360) are never discarded: their active TTL is refreshed before
   * the store sweep.
   */
  async sweepExpired(): Promise<void> {
    const now = this.now();
    for (const room of this.roomsByCode.values()) {
      if (room.record.expiresAt > now) continue;
      if (!this.outlivesTtl(room)) continue;
      await this.setRoomExpiry(room, this.roomTtlMs);
    }
    if (this.store.sweep !== undefined) {
      await this.closeAbandonedSeries(now);
      try {
        await this.store.sweep(now);
      } catch (error) {
        this.onError(error);
      }
    }
    for (const [code, room] of [...this.roomsByCode.entries()]) {
      if (room.record.expiresAt > now) continue;
      if (room.status === "lobby" && !this.hasNoOccupants(room)) continue;
      this.discardRoom(code, room);
      this.shortenedIdleRooms.delete(code);
    }
  }

  /** Lets extensions keep what an abandoned series played, before the sweep. */
  private async closeAbandonedSeries(now: number): Promise<void> {
    let records: RoomRecord[];
    try {
      records = (await this.store.listExpiredSeriesRooms?.(now)) ?? [];
    } catch (error) {
      this.onError(error);
      return;
    }
    for (const record of records) {
      const room: ActiveRoom = {
        record,
        seats: record.seats,
        conns: {},
        ready: {},
        resolvedDecks: {},
        invalidDecks: {},
        seed: undefined,
        status: "playing",
        session: null,
        sentDefs: {},
        rematch: idleRematch(),
      };
      try {
        for (const extension of this.extensions) await extension.onSeriesAbandoned?.(room);
      } catch (error) {
        this.onError(error);
      }
    }
  }

  /** Shortens (or extends) a room's persisted TTL and keeps the in-memory record in sync. */
  async setRoomExpiry(room: ActiveRoom, ttlMs: number): Promise<void> {
    const expiresAt = this.now() + Math.max(0, ttlMs);
    if (room.record.expiresAt === expiresAt) return;
    const nextRecord: RoomRecord = { ...room.record, expiresAt };
    try {
      await this.store.updateRoom(nextRecord);
    } catch (error) {
      this.onError(error);
    }
    room.record = nextRecord;
  }

  /**
   * A match with a person is being played (#1356): against another person or a
   * persona. A lobby is not a match, and a match nobody holds any more (both
   * gone) does not count; a lone absent person counts until the disconnect
   * grace concedes.
   */
  private hasPersonMatch(): boolean {
    for (const room of this.roomsByCode.values()) {
      if (room.status !== "playing" || this.hasNoOccupants(room)) continue;
      const person = SEATS.some(
        (seat) => room.seats[seat] !== undefined && room.seats[seat].personaId === undefined,
      );
      if (person) return true;
    }
    return false;
  }

  /** Persona x persona tables wait while a person plays (#1356). */
  personaTablesPaused(): boolean {
    return this.personaSettings.pauseTables && this.hasPersonMatch();
  }

  /** A persona has no socket: it holds its seat while its match is being played (#1360). */
  private isPersonaPlaying(room: ActiveRoom, seat: Seat): boolean {
    if (room.status !== "playing" || !this.personaSettings.enabled) return false;
    return room.seats[seat]?.personaId !== undefined;
  }

  /** Someone holds the seat: a socket, or a persona in a running match. */
  isSeatOccupied(room: ActiveRoom, seat: Seat): boolean {
    return room.conns[seat] !== undefined || this.isPersonaPlaying(room, seat);
  }

  private hasNoOccupants(room: ActiveRoom): boolean {
    return !SEATS.some((seat) => this.isSeatOccupied(room, seat));
  }

  /** Rooms whose active TTL is renewed instead of letting them expire. */
  private outlivesTtl(room: ActiveRoom): boolean {
    if (room.status === "lobby") return !this.hasNoOccupants(room);
    return SEATS.some((seat) => this.isPersonaPlaying(room, seat));
  }

  /** No seat occupant and no spectator socket is attached to the room. */
  isRoomEmpty(room: ActiveRoom): boolean {
    if (!this.hasNoOccupants(room)) return false;
    return this.presenceFor(room).spectators === 0;
  }

  /** Drops an empty room from memory; its short-TTL record stays in the store for resume. */
  releaseRoomIfEmpty(room: ActiveRoom): boolean {
    if (!this.isRoomEmpty(room)) return false;
    if (this.roomsByCode.get(room.record.code) !== room) return false;
    this.discardRoom(room.record.code, room);
    return true;
  }

  /**
   * Abandons a room once no seat is occupied (explicit `leave` in a running
   * match, or a bound socket moving to another room): short TTL and immediate
   * memory release, dropping any attached spectator sockets. Lobby rooms are
   * never shortened here (#1175): only an explicit host `leave` closes them;
   * a dropped socket or navigation keeps the invite alive for its active TTL.
   */
  async abandonRoomIfEmpty(room: ActiveRoom): Promise<boolean> {
    if (!this.hasNoOccupants(room)) return false;
    if (room.status === "lobby") return false;
    const ttl = room.status === "finished" ? this.finishedRoomTtlMs : this.abandonedRoomTtlMs;
    await this.setRoomExpiry(room, ttl);
    if (room.status === "playing") this.shortenedIdleRooms.add(room.record.code);
    if (this.roomsByCode.get(room.record.code) !== room) return false;
    this.discardRoom(room.record.code, room);
    return true;
  }

  /**
   * Finished-room TTL policy (#1171): while both seats stay connected on the
   * result screen the room keeps the active TTL so a rematch vote is accepted
   * no matter how long they read the result; as soon as a seat leaves or
   * disconnects it drops to the short finished TTL. With `extendShort` false
   * (token resume of a single seat) an already-short TTL is not refreshed
   * until both seats are back.
   */
  async syncFinishedRoomExpiry(
    room: ActiveRoom,
    options: { readonly extendShort?: boolean } = {},
  ): Promise<void> {
    if (room.status !== "finished") return;
    const bothConnected = room.conns.p1 !== undefined && room.conns.p2 !== undefined;
    if (bothConnected) {
      await this.setRoomExpiry(room, this.roomTtlMs);
      return;
    }
    if (options.extendShort === false) return;
    await this.setRoomExpiry(room, this.finishedRoomTtlMs);
  }

  /**
   * Releases an idle room from memory: finished rooms leave memory once no
   * seat or spectator remains and get the short TTL then; playing rooms with no
   * seats get the abandoned TTL and are dropped even if a spectator is
   * attached (spectators never count as occupancy; token resume rehydrates
   * from the store and restores the active TTL). Lobby rooms keep their active
   * TTL and stay in memory across WS drops so reopening the invite resumes the
   * host seat with the same seed; only an explicit host `leave` closes them
   * (#1175).
   */
  async releaseIdleRoom(room: ActiveRoom): Promise<boolean> {
    if (room.status === "finished") {
      if (!this.isRoomEmpty(room)) return false;
      await this.setRoomExpiry(room, this.finishedRoomTtlMs);
      return this.releaseRoomIfEmpty(room);
    }
    if (room.status === "lobby") return false;
    // Spectators never count as occupancy: an idle playing room with no seat
    // leaks no grace and is released even while someone watches it (#1120).
    if (!this.hasNoOccupants(room)) return false;
    await this.setRoomExpiry(room, this.abandonedRoomTtlMs);
    this.shortenedIdleRooms.add(room.record.code);
    if (this.roomsByCode.get(room.record.code) !== room) return false;
    this.discardRoom(room.record.code, room);
    return true;
  }

  /**
   * Restores the active TTL when a seat reconnects to a playing match
   * shortened by idle cleanup (the room may have been rehydrated from the
   * store, so the marker lives by code and not by the in-memory object). Lobby
   * rooms are never shortened (#1175), so this is a no-op for them.
   */
  async restoreIdleRoomExpiry(room: ActiveRoom): Promise<void> {
    if (!this.shortenedIdleRooms.has(room.record.code)) return;
    this.shortenedIdleRooms.delete(room.record.code);
    if (room.status === "finished") return;
    await this.setRoomExpiry(room, this.roomTtlMs);
  }

  private discardRoom(code: string, room: ActiveRoom): void {
    this.roomsByCode.delete(code);
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.clients.delete(connection);
      delete room.conns[seat];
    }
    this.notifyRoomDiscarded(room);
  }

  send(connection: RoomConnection, message: ServerMessage): void {
    try {
      connection.send(message);
    } catch (error) {
      this.onError(error);
    }
  }

  sendError(connection: RoomConnection, code: TransportErrorCode, message: string): void {
    this.send(connection, { type: "error", v: PROTOCOL_VERSION, code, message });
  }

  /** Refuses a `series*` message, saying so to a page that understands it (#1488). */
  sendSeriesError(connection: RoomConnection, code: TransportErrorCode, message: string): void {
    this.send(connection, {
      type: "error",
      v: PROTOCOL_VERSION,
      code,
      message,
      ...(connection.series === true ? { about: "series" as const } : {}),
    });
  }

  sendDeckError(connection: RoomConnection, message: string, issues: readonly DeckIssue[]): void {
    const truncate = (text: string, max: number) =>
      text.length <= max ? text : `${text.slice(0, max - 1)}…`;
    const safeIssues = issues.slice(0, 32).map((issue) => ({
      code: issue.code,
      message: truncate(issue.message, 512),
      ...(issue.cards === undefined
        ? {}
        : { cards: issue.cards.slice(0, 60).map((name) => truncate(name, 120)) }),
    }));
    this.send(connection, {
      type: "error",
      v: PROTOCOL_VERSION,
      code: "invalid_deck",
      message: truncate(message, 4096),
      ...(safeIssues.length === 0 ? {} : { issues: safeIssues }),
    });
  }

  sendRejected(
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

  /** Seats marked as personas in this room (internal; never sent to clients). */
  personaSeats(room: ActiveRoom): Seat[] {
    return SEATS.filter((seat) => room.seats[seat]?.personaId !== undefined);
  }

  notifyRoomLoaded(room: ActiveRoom): void {
    for (const extension of this.extensions) {
      try {
        const result = extension.onRoomLoaded?.(room);
        if (result !== undefined)
          void Promise.resolve(result).catch((error) => this.onError(error));
      } catch (error) {
        this.onError(error);
      }
    }
  }

  bindingOf(connection: RoomConnection): ClientBinding | undefined {
    return this.clients.get(connection);
  }

  requireBinding(connection: RoomConnection): ClientBinding | null {
    const binding = this.bindingOf(connection);
    if (binding === undefined) {
      this.sendError(connection, "unauthorized", "Join or resume a room first");
      return null;
    }
    return binding;
  }

  /** Removes a socket from its current seat/room without destroying the token. */
  detachClient(connection: RoomConnection): ActiveRoom | null {
    const binding = this.clients.get(connection);
    if (binding === undefined) return null;
    this.clients.delete(connection);
    if (binding.room.conns[binding.seat] === connection) {
      delete binding.room.conns[binding.seat];
      return binding.room;
    }
    return null;
  }

  /**
   * Moves a socket out of a previous room before binding it elsewhere: updates
   * presence/room, starts the disconnect grace if a match is running, and
   * abandons the old room when no seat remains.
   */
  async detachPreviousRoom(connection: RoomConnection): Promise<void> {
    const binding = this.bindingOf(connection);
    const room = this.detachClient(connection);
    if (room === null || binding === undefined) return;
    this.broadcastPresence(room);
    this.broadcastRoom(room);
    this.notifySeatDisconnected(room, binding.seat);
    await this.syncFinishedRoomExpiry(room);
    this.broadcastClocks(room);
    await this.abandonRoomIfEmpty(room);
  }

  bindClient(connection: RoomConnection, room: ActiveRoom, seat: Seat): void {
    this.clients.set(connection, { room, seat });
    room.conns[seat] = connection;
  }

  findSeatByToken(room: ActiveRoom, token: string): Seat | null {
    for (const seat of SEATS) {
      const record = room.seats[seat];
      if (record !== undefined && sameTokenHash(token, record.tokenHash)) return seat;
    }
    return null;
  }

  async resolveDeck(
    choice: DeckChoice,
    seat: Seat,
    ownerId?: string,
  ): Promise<
    | { readonly ok: true; readonly deck: ResolvedDeck }
    | { readonly ok: false; readonly message: string; readonly issues: readonly DeckIssue[] }
  > {
    try {
      const deckName =
        choice.kind === "list" ? (seat === "p1" ? "Player 1 deck" : "Player 2 deck") : undefined;
      const deck = await resolveDeckChoice(choice, {
        ...(deckName === undefined ? {} : { deckName }),
        ...(this.getSavedDeck === undefined ? {} : { getSavedDeck: this.getSavedDeck }),
        ...(ownerId === undefined ? {} : { ownerId }),
      });
      return { ok: true, deck };
    } catch (error) {
      if (error instanceof DeckChoiceError)
        return { ok: false, message: error.message, issues: error.issues };
      throw error;
    }
  }

  defaultDeckChoice(seat: Seat): DeckChoice {
    return seat === "p1" ? { kind: "starter", id: "annie" } : { kind: "starter", id: "garen" };
  }

  presenceFor(room: ActiveRoom): PresenceView {
    const seatPresence = (seat: Seat) => ({
      connected: room.conns[seat] !== undefined,
      name: room.seats[seat]?.name ?? (seat === "p1" ? "Player 1" : "Player 2"),
    });
    let presence: PresenceView = {
      seats: { p1: seatPresence("p1"), p2: seatPresence("p2") },
      spectators: 0,
    };
    for (const extension of this.extensions) {
      const next = extension.decoratePresence?.(room, presence);
      if (next !== undefined) presence = next;
    }
    return presence;
  }

  clocks(room: ActiveRoom): MatchClocks {
    let clocks = defaultClocks();
    for (const extension of this.extensions) {
      const next = extension.clocks?.(room);
      if (next === undefined) continue;
      clocks = {
        actionDeadlineAt: { ...clocks.actionDeadlineAt, ...next.actionDeadlineAt },
        disconnectDeadlineAt: { ...clocks.disconnectDeadlineAt, ...next.disconnectDeadlineAt },
      };
    }
    return clocks;
  }

  seatView(room: ActiveRoom, seat: Seat): SeatView | undefined {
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

  /** `viewer`: the socket it goes to; only one with `?series=1` hears of a best of 3. */
  roomView(room: ActiveRoom, viewer?: RoomConnection): RoomView {
    const seats: Partial<Record<Seat, SeatView>> = {};
    for (const seat of SEATS) {
      const view = this.seatView(room, seat);
      if (view !== undefined) seats[seat] = view;
    }
    let view: RoomView = {
      code: room.record.code,
      hostSeat: room.record.hostSeat,
      status: room.status,
      practice: room.record.practice === true,
      mode: room.record.mode ?? "casual",
      ...(room.seed !== undefined ? { seed: room.seed } : {}),
      seats,
      matchId: room.record.currentMatchId,
      ...(room.historyAvailable === undefined ? {} : { historyAvailable: room.historyAvailable }),
      rematch: { ...room.rematch, votes: [...room.rematch.votes] },
      spectatorCount: 0,
      canSpectate: false,
      cosmetics: {
        p1: normalizeSeatCosmetics(room.resolvedDecks.p1?.cosmetics),
        p2: normalizeSeatCosmetics(room.resolvedDecks.p2?.cosmetics),
      },
      ...(room.ratings === undefined ? {} : { ratings: room.ratings }),
      ...(viewer?.series === true && room.record.series !== undefined
        ? { bestOf: 3 as const }
        : {}),
    };
    for (const extension of this.extensions) {
      const next = extension.decorateRoomView?.(room, view);
      if (next !== undefined) view = next;
    }
    return view;
  }

  snapshotFor(room: ActiveRoom, seat: Seat): MatchSnapshot {
    if (room.session === null) throw new Error("Room has no active match");
    const snapshot = room.session.snapshotFor(seat, {
      clocks: this.clocks(room),
      presence: this.presenceFor(room),
      rematch: { ...room.rematch, votes: [...room.rematch.votes] },
      practice: room.record.practice === true,
      mode: room.record.mode ?? "casual",
    });
    // Só uma partida encerrada expõe o resultado Ranked (#1241): o matchStart
    // de uma revanche nunca carrega o resultado da partida anterior.
    const finished = room.status === "finished";
    const rankedResult = finished ? room.rankedResults?.[seat] : undefined;
    const rankedResultError = finished ? room.rankedResultError : undefined;
    return {
      ...snapshot,
      ...(rankedResult === undefined ? {} : { rankedResult }),
      ...(rankedResultError === undefined ? {} : { rankedResultError }),
    };
  }

  /**
   * Sends a full `stateSync` snapshot after Undo/Redo to each connected seat
   * and lets the extensions resync (spectator projection, timers). The wire
   * seq is monotonic and greater than every frame previously sent.
   */
  async broadcastStateSync(room: ActiveRoom): Promise<void> {
    const session = room.session;
    if (session === null) return;
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      const snapshot = this.snapshotFor(room, seat);
      room.sentDefs[seat] = snapshot.defs;
      this.send(connection, { type: "stateSync", v: PROTOCOL_VERSION, snapshot });
    }
    for (const extension of this.extensions) {
      const result = extension.onStateSynced?.(room, session);
      if (result !== undefined) await result;
    }
  }

  broadcastRoom(room: ActiveRoom): void {
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.send(connection, {
        type: "room",
        v: PROTOCOL_VERSION,
        room: this.roomView(room, connection),
      });
    }
    for (const extension of this.extensions) extension.onRoomBroadcast?.(room);
  }

  broadcastPresence(room: ActiveRoom): void {
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.send(connection, {
        type: "presence",
        v: PROTOCOL_VERSION,
        presence: this.presenceFor(room),
      });
    }
    for (const extension of this.extensions) extension.onPresenceBroadcast?.(room);
  }

  /** Pushes recomputed deadlines after a presence change without advancing the match. */
  broadcastClocks(room: ActiveRoom): void {
    if (room.session === null || room.status !== "playing") return;
    const clocks = this.clocks(room);
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.send(connection, { type: "clocks", v: PROTOCOL_VERSION, clocks });
    }
    for (const extension of this.extensions) extension.onClocksBroadcast?.(room, clocks);
  }

  broadcastRematch(room: ActiveRoom): void {
    const rematch = { ...room.rematch, votes: [...room.rematch.votes] };
    for (const seat of SEATS) {
      const connection = room.conns[seat];
      if (connection === undefined) continue;
      this.send(connection, { type: "rematch", v: PROTOCOL_VERSION, rematch });
    }
    for (const extension of this.extensions) extension.onRematchBroadcast?.(room);
  }

  /** Lets an extension intercept a message before the handler registry sees it. */
  interceptMessage(connection: RoomConnection, message: ClientMessage): boolean {
    for (const extension of this.extensions) {
      if (extension.onBeforeMessage?.(connection, message) === true) return true;
    }
    return false;
  }

  async notifyRoomCreated(room: ActiveRoom): Promise<void> {
    for (const extension of this.extensions) extension.onRoomCreated?.(room);
  }

  notifyRoomDiscarded(room: ActiveRoom): void {
    for (const extension of this.extensions) extension.onRoomDiscarded?.(room);
  }

  /** API server stopping: extensions drop the timers still armed in memory. */
  notifyServerStopped(): void {
    for (const extension of this.extensions) extension.onServerStopped?.();
  }

  async notifyMatchStarted(room: ActiveRoom, session: MatchSession): Promise<void> {
    for (const extension of this.extensions) {
      const result = extension.onMatchStarted?.(room, session);
      if (result !== undefined) await result;
    }
  }

  /** Internal listeners (persona table scheduler, #1317) notified after extensions. */
  addMatchFinishedListener(listener: (room: ActiveRoom) => void): () => void {
    this.matchFinishedListeners.add(listener);
    return () => {
      this.matchFinishedListeners.delete(listener);
    };
  }

  async notifyMatchFinished(room: ActiveRoom, session: MatchSession): Promise<void> {
    const finishedAt = room.finishedAt ?? this.now();
    room.finishedAt = finishedAt;
    const info: MatchFinishedInfo = { finishedAt, season: seasonFor(finishedAt) };
    for (const extension of this.extensions) {
      const result = extension.onMatchFinished?.(room, session, info);
      if (result !== undefined) await result;
    }
    for (const listener of this.matchFinishedListeners) {
      try {
        listener(room);
      } catch (error) {
        this.onError(error);
      }
    }
  }

  notifySeriesChanged(room: ActiveRoom): void {
    for (const extension of this.extensions) extension.onSeriesChanged?.(room);
  }

  async notifySeriesFinished(room: ActiveRoom): Promise<void> {
    const finishedAt = room.finishedAt ?? this.now();
    room.finishedAt = finishedAt;
    const info: MatchFinishedInfo = { finishedAt, season: seasonFor(finishedAt) };
    for (const extension of this.extensions) {
      const result = extension.onSeriesFinished?.(room, info);
      if (result !== undefined) await result;
    }
  }

  async notifyStateCommitted(room: ActiveRoom, info: StateCommittedInfo): Promise<void> {
    for (const extension of this.extensions) {
      const result = extension.onStateCommitted?.(room, info);
      if (result !== undefined) await result;
    }
  }

  notifySeatConnected(room: ActiveRoom, seat: Seat): void {
    for (const extension of this.extensions) extension.onSeatConnected?.(room, seat);
  }

  notifySeatDisconnected(room: ActiveRoom, seat: Seat): void {
    for (const extension of this.extensions) extension.onSeatDisconnected?.(room, seat);
  }

  notifyConnectionClosed(connection: RoomConnection): void {
    for (const extension of this.extensions) extension.onConnectionClosed?.(connection);
  }

  async findRoom(code: string): Promise<ActiveRoom | null> {
    const active = this.roomsByCode.get(code);
    if (active !== undefined) {
      const now = this.now();
      if (active.record.expiresAt > now) return active;
      if (this.outlivesTtl(active)) {
        await this.setRoomExpiry(active, this.roomTtlMs);
        return active;
      }
      this.discardRoom(code, active);
    }
    const record = await this.store.findRoomByCode(code);
    if (record === null) return null;

    let session: MatchSession | null = null;
    let status: ActiveRoom["status"] = record.currentMatchId === null ? "lobby" : "playing";
    let seed: number | undefined;
    let historyAvailable: boolean | undefined;
    const resolvedDecks: Partial<Record<Seat, ResolvedDeck>> = {};
    if (record.currentMatchId !== null) {
      const match = await this.store.getMatch(record.currentMatchId);
      if (match === null) {
        throw new RoomRestoreError(`Stored match ${record.currentMatchId} was not found`);
      }
      try {
        const defs = reconstructDefs(match.deckLists);
        session = MatchSession.fromPersisted(match, defs);
      } catch (error) {
        if (error instanceof ReplayDriftError) throw error;
        throw new RoomRestoreError(`Stored match ${match.id} could not be restored`, error);
      }
      seed = match.config.seed;
      status = match.status === "finished" ? "finished" : "playing";
      if (status === "finished") {
        historyAvailable = false;
        try {
          historyAvailable = (await this.store.getMatchHistory(match.id)) !== null;
        } catch (error) {
          this.onError(error);
        }
      }
      const catalog = getCardCatalog();
      for (const seat of SEATS) {
        const list = match.deckLists[seat];
        const config = match.config.players[seat];
        if (list === undefined || config === undefined) continue;
        try {
          resolvedDecks[seat] = resolvedFromMatch(seat, list, config, catalog, {
            cosmetics: match.cosmetics?.[seat],
            cardArts: match.cardArts?.[seat],
            ...(match.deckMeta?.[seat] === undefined ? {} : { deckMeta: match.deckMeta[seat] }),
          });
        } catch (error) {
          if (error instanceof ReplayDriftError) throw error;
          throw new RoomRestoreError(`Stored match ${match.id} decks could not be restored`, error);
        }
      }
    }

    const series = record.series?.state ?? null;
    if (series !== null) {
      // The match lists carry the sideboard changes: a rematch starts over from
      // the registered decks, and the room plays on while the series does.
      const catalog = getCardCatalog();
      for (const seat of SEATS) {
        try {
          resolvedDecks[seat] = resolvedFromSnapshot(seat, series.decks[seat], catalog);
        } catch (error) {
          throw new RoomRestoreError(`Series ${series.id} decks could not be restored`, error);
        }
      }
      if (series.winner === null) status = "playing";
    }

    if (record.currentMatchId === null) {
      const catalog = getCardCatalog();
      for (const seat of SEATS) {
        const snapshot = record.seatDecks?.[seat];
        if (snapshot === undefined || resolvedDecks[seat] !== undefined) continue;
        resolvedDecks[seat] = resolvedFromSnapshot(seat, snapshot, catalog);
      }
    }

    let rankedResults: Partial<Record<Seat, RankedResultView>> | undefined;
    let rankedResultError: string | undefined;
    if (status === "finished" && record.mode === "ranked" && record.currentMatchId !== null) {
      try {
        const rankedMatch = await this.store.getRankedMatch(record.currentMatchId);
        if (rankedMatch === null) {
          rankedResultError = "Ranked rating is unavailable.";
        } else {
          const results: Partial<Record<Seat, RankedResultView>> = {};
          const profiles: Partial<Record<Seat, RankedProfile>> = {};
          for (const seat of SEATS) {
            const accountId = record.seats[seat]?.accountId;
            if (accountId === undefined) continue;
            let profile: RankedProfile | null = null;
            try {
              profile = await this.store.getRankedProfile(accountId, rankedMatch.season);
            } catch (error) {
              this.onError(error);
            }
            const before = seat === "p1" ? rankedMatch.p1RatingBefore : rankedMatch.p2RatingBefore;
            const after = seat === "p1" ? rankedMatch.p1RatingAfter : rankedMatch.p2RatingAfter;
            const winner = rankedMatch.winnerSeat === seat;
            profiles[seat] = profile ?? {
              accountId,
              season: rankedMatch.season,
              rating: after,
              peakRating: Math.max(before, after),
              games: 1,
              wins: winner ? 1 : 0,
              losses: winner ? 0 : 1,
            };
          }
          if (profiles.p1 !== undefined && profiles.p2 !== undefined) {
            const pair = { p1: profiles.p1, p2: profiles.p2 };
            results.p1 = rankedResultForSeat(rankedMatch, pair, "p1");
            results.p2 = rankedResultForSeat(rankedMatch, pair, "p2");
            for (const seat of SEATS) {
              const result = results[seat];
              if (result !== undefined) {
                rankedResults = { ...rankedResults, [seat]: result };
              }
            }
          } else {
            rankedResultError = "Ranked rating is unavailable.";
          }
        }
      } catch (error) {
        this.onError(error);
        rankedResultError = "Ranked rating is unavailable.";
      }
    }

    const room: ActiveRoom = {
      record,
      rehydrated: true,
      seats: {
        ...(record.seats.p1 === undefined ? {} : { p1: record.seats.p1 }),
        ...(record.seats.p2 === undefined ? {} : { p2: record.seats.p2 }),
      },
      conns: {},
      ready: {},
      resolvedDecks,
      invalidDecks: {},
      seed,
      status,
      session,
      sentDefs: {},
      rematch: idleRematch(),
      ...(historyAvailable === undefined ? {} : { historyAvailable }),
      ...(rankedResults === undefined ? {} : { rankedResults }),
      ...(rankedResultError === undefined ? {} : { rankedResultError }),
    };
    await reconcileLoadedSeries(this, room);
    // Another queue may have loaded the same room while this one read the store.
    const loaded = this.roomsByCode.get(record.code);
    if (loaded !== undefined) return loaded;
    this.roomsByCode.set(record.code, room);
    this.notifyRoomLoaded(room);
    return room;
  }
}
