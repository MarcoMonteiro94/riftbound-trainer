/**
 * Serviço da fila de Quick match (F7 I8b): liga o `Matchmaker` (I8a) ao
 * `RoomRuntime` para criar sala + partida no pareamento, responder
 * `queue matched` com `roomCode`/`seat`/`token` e limpar tickets em
 * cancel/close/timeout/shutdown.
 *
 * A conexão é identificada pelo `connection.id` gerado pelo servidor, então
 * o mesmo socket nunca pareia consigo mesmo. O serviço é registrado por
 * `RoomRuntime` num WeakMap para o handler `queue` e a extensão de limpeza o
 * encontrarem sem alterar o núcleo congelado do refactor `#864`.
 */

import {
  DeckChoiceError,
  PROTOCOL_VERSION,
  idleRematch,
  type ClientMessage,
  type DeckChoice,
  type RoomRecord,
} from "@/lib/sim/online";
import { Matchmaker, type MatchmakerMatch, type MatchmakerTicket } from "./matchmaker";
import { startMatch } from "./room-match";
import { hashToken, messageOf } from "./room-support";
import type { ActiveRoom, RoomConnection, RoomScheduleHandle } from "./room-types";
import type { RoomRuntime } from "./room-runtime";

type QueueMessage = Extract<ClientMessage, { type: "queue" }>;

export interface QueueServiceOptions {
  /** Clock forwarded to the matchmaker (default the runtime clock). */
  readonly now?: () => number;
  /** Waiting ticket TTL in ms (default `DEFAULT_TICKET_TTL_MS`). */
  readonly ticketTtlMs?: number;
  readonly newTicketId?: () => string;
  /** Injectable timer factory (default the runtime scheduler). */
  readonly schedule?: (callback: () => void, ms: number) => RoomScheduleHandle;
}

interface PendingConnection {
  readonly connection: RoomConnection;
  readonly ticketId: string;
}

const services = new WeakMap<RoomRuntime, QueueService>();

const DEFAULT_DECK: DeckChoice = { kind: "starter", id: "annie" };
const STUB_NOT_ALLOWED = "This action is not available yet";

/** Existing queue service for a runtime, if any (used by cleanup/shutdown). */
export function queueServiceFor(rt: RoomRuntime): QueueService | undefined {
  return services.get(rt);
}

/** Creates the queue service lazily on a runtime (handler and server use this). */
export function ensureQueueService(rt: RoomRuntime): QueueService {
  const existing = services.get(rt);
  if (existing !== undefined) return existing;
  return new QueueService(rt);
}

export class QueueService {
  private readonly rt: RoomRuntime;
  private readonly matchmaker: Matchmaker;
  private readonly schedule: (callback: () => void, ms: number) => RoomScheduleHandle;
  private readonly connections = new Map<string, PendingConnection>();
  private readonly timers = new Map<string, RoomScheduleHandle>();
  private closed = false;

  constructor(rt: RoomRuntime, options: QueueServiceOptions = {}) {
    this.rt = rt;
    const now = options.now ?? rt.now;
    this.matchmaker = new Matchmaker({
      now,
      ...(options.ticketTtlMs === undefined ? {} : { ticketTtlMs: options.ticketTtlMs }),
      ...(options.newTicketId === undefined ? {} : { newTicketId: options.newTicketId }),
      deckOptions: {
        ...(rt.getSavedDeck === undefined ? {} : { getSavedDeck: rt.getSavedDeck }),
      },
    });
    this.schedule = options.schedule ?? ((callback, ms) => rt.schedule(callback, ms));
    services.set(rt, this);
  }

  get pendingCount(): number {
    return this.matchmaker.pendingCount;
  }

  async handleJoin(
    rt: RoomRuntime,
    connection: RoomConnection,
    message: QueueMessage,
  ): Promise<void> {
    if (this.closed) {
      rt.sendError(connection, "not_allowed", "The server is shutting down");
      return;
    }
    if (rt.bindingOf(connection) !== undefined) {
      rt.sendError(connection, "not_allowed", STUB_NOT_ALLOWED);
      return;
    }

    let result;
    try {
      result = await this.matchmaker.enqueue({
        playerId: connection.id,
        ...(message.name === undefined ? {} : { name: message.name }),
        deck: message.deck ?? DEFAULT_DECK,
      });
    } catch (error) {
      if (error instanceof DeckChoiceError) {
        rt.sendDeckError(connection, error.message, error.issues);
        return;
      }
      rt.onError(error);
      rt.sendError(connection, "internal_error", "Quick match could not be started");
      return;
    }

    for (const expired of result.expired) this.notifyExpired(rt, expired, connection.id);

    if (result.created || !this.connections.has(connection.id)) {
      this.clearTimer(result.ticket.id);
      this.connections.set(connection.id, {
        connection,
        ticketId: result.ticket.id,
      });
      this.scheduleExpiry(rt, result.ticket.id, result.ticket.expiresAt);
    }
    if (result.match === null) {
      rt.send(connection, { type: "queue", v: PROTOCOL_VERSION, state: "waiting" });
      return;
    }

    await this.startMatchedRoom(rt, result.match);
  }

  handleCancel(rt: RoomRuntime, connection: RoomConnection): void {
    const entry = this.connections.get(connection.id);
    if (entry !== undefined) {
      this.clearTimer(entry.ticketId);
      this.matchmaker.cancel(connection.id);
      this.connections.delete(connection.id);
    }
    rt.send(connection, { type: "queue", v: PROTOCOL_VERSION, state: "cancelled" });
  }

  /** Removes a closed socket's waiting ticket and timer. */
  onConnectionClosed(connection: RoomConnection): void {
    const entry = this.connections.get(connection.id);
    if (entry === undefined) return;
    this.clearTimer(entry.ticketId);
    this.matchmaker.cancel(connection.id);
    this.connections.delete(connection.id);
  }

  /** Cancels every waiting ticket and timer on server shutdown. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const handle of this.timers.values()) handle.cancel();
    this.timers.clear();
    for (const playerId of this.connections.keys()) this.matchmaker.cancel(playerId);
    this.connections.clear();
  }

  private scheduleExpiry(rt: RoomRuntime, ticketId: string, expiresAt: number): void {
    const delay = Math.max(0, expiresAt - rt.now());
    const handle = this.schedule(() => {
      this.timers.delete(ticketId);
      if (this.closed) return;
      void rt
        .enqueue(async () => {
          if (this.closed) return;
          this.expireNow(rt);
        })
        .catch((error: unknown) => {
          rt.onError(error);
        });
    }, delay);
    this.timers.set(ticketId, handle);
  }

  private expireNow(rt: RoomRuntime): void {
    const expired = this.matchmaker.expire();
    for (const ticket of expired) this.notifyExpired(rt, ticket);
  }

  private notifyExpired(rt: RoomRuntime, ticket: MatchmakerTicket, keepPlayerId?: string): void {
    this.clearTimer(ticket.id);
    const entry = this.connections.get(ticket.playerId);
    if (entry === undefined || entry.ticketId !== ticket.id) return;
    this.connections.delete(ticket.playerId);
    if (ticket.playerId === keepPlayerId) return;
    rt.send(entry.connection, { type: "queue", v: PROTOCOL_VERSION, state: "cancelled" });
  }

  private clearTimer(ticketId: string): void {
    const handle = this.timers.get(ticketId);
    if (handle === undefined) return;
    handle.cancel();
    this.timers.delete(ticketId);
  }

  private async startMatchedRoom(rt: RoomRuntime, match: MatchmakerMatch): Promise<void> {
    const p1Connection = this.connections.get(match.p1.playerId)?.connection;
    const p2Connection = this.connections.get(match.p2.playerId)?.connection;
    for (const ticket of [match.p1, match.p2]) {
      this.clearTimer(ticket.id);
      const entry = this.connections.get(ticket.playerId);
      if (entry !== undefined && entry.ticketId === ticket.id) {
        this.connections.delete(ticket.playerId);
      }
    }

    const tokenP1 = rt.newToken();
    const tokenP2 = rt.newToken();
    let record: RoomRecord | null = null;
    for (let attempt = 0; attempt < 20 && record === null; attempt += 1) {
      const code = rt.newCode();
      try {
        record = await rt.store.createRoom({
          code,
          hostSeat: "p1",
          seats: {
            p1: { name: match.p1.name, tokenHash: hashToken(tokenP1) },
            p2: { name: match.p2.name, tokenHash: hashToken(tokenP2) },
          },
        });
      } catch (error) {
        if (messageOf(error).includes("already exists")) continue;
        rt.onError(error);
        this.sendMatchError(
          rt,
          p1Connection,
          p2Connection,
          "storage_error",
          "The match could not be created",
        );
        return;
      }
    }
    if (record === null) {
      this.sendMatchError(
        rt,
        p1Connection,
        p2Connection,
        "storage_error",
        "Could not allocate a unique room code",
      );
      return;
    }

    const room: ActiveRoom = {
      record,
      seats: {
        p1: { name: match.p1.name, tokenHash: hashToken(tokenP1) },
        p2: { name: match.p2.name, tokenHash: hashToken(tokenP2) },
      },
      conns: {},
      ready: {},
      resolvedDecks: { p1: match.p1.deck, p2: match.p2.deck },
      invalidDecks: {},
      seed: undefined,
      status: "lobby",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
    };
    rt.roomsByCode.set(record.code, room);

    if (p1Connection !== undefined) rt.bindClient(p1Connection, room, "p1");
    if (p2Connection !== undefined) rt.bindClient(p2Connection, room, "p2");

    try {
      await startMatch(rt, room);
    } catch (error) {
      rt.onError(error);
      if (p1Connection !== undefined) rt.detachClient(p1Connection);
      if (p2Connection !== undefined) rt.detachClient(p2Connection);
      rt.roomsByCode.delete(record.code);
      this.sendMatchError(
        rt,
        p1Connection,
        p2Connection,
        "storage_error",
        "The match could not be started",
      );
      return;
    }

    if (p1Connection !== undefined) {
      rt.notifySeatConnected(room, "p1");
      rt.send(p1Connection, {
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "matched",
        roomCode: record.code,
        seat: "p1",
        token: tokenP1,
      });
    }
    if (p2Connection !== undefined) {
      rt.notifySeatConnected(room, "p2");
      rt.send(p2Connection, {
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "matched",
        roomCode: record.code,
        seat: "p2",
        token: tokenP2,
      });
    }
  }

  private sendMatchError(
    rt: RoomRuntime,
    p1: RoomConnection | undefined,
    p2: RoomConnection | undefined,
    code: "storage_error",
    message: string,
  ): void {
    if (p1 !== undefined) rt.sendError(p1, code, message);
    if (p2 !== undefined) rt.sendError(p2, code, message);
  }
}
