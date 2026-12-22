/**
 * Serviço da fila de Casual/Ranked (F7 I8b + F8 #1008): liga o `Matchmaker` ao
 * `RoomRuntime` para criar sala + partida no pareamento, responder `queue`
 * (waiting/matched/cancelled) com roomCode/seat/token, e limpar tickets em
 * cancel/close/timeout/shutdown.
 *
 * Casual: ausência de `mode` = casual, sem efeito nem leitura de rating
 * (#1245). Ranked: exige `accountId` verificado no servidor
 * (`connection.accountId`, nunca o corpo do cliente). Desde a #1042 o
 * `RoomManager` rejeita conexões sem sessão antes de chegar aqui; a fila não
 * expõe identidade, token nem rating de terceiros: o `rating` enviado é só o
 * do próprio jogador e só existe em Ranked.
 *
 * Fila por conexão (`connection.id`) e por conta (uma conta por vez, com rate
 * limit de ações por conta), então abrir conexões novas não fura os limites.
 */

import {
  DeckChoiceError,
  PROTOCOL_VERSION,
  freshRankedProfile,
  idleRematch,
  rankedProfileView,
  resolveDeckChoice,
  seasonFor,
  type ClientMessage,
  type DeckChoice,
  type MatchMode,
  type RankedProfileView,
  type ResolvedDeck,
  type RoomRecord,
} from "@/lib/sim/online";
import { normalizeSeatCosmetics } from "@/lib/cosmetics";
import {
  PERSONAS,
  personaDeckList,
  pickPersona,
  type Persona,
  type PersonaSettings,
} from "./personas";
import {
  Matchmaker,
  MatchmakerError,
  type MatchmakerMatch,
  type MatchmakerTicket,
} from "./matchmaker";
import { startMatch } from "./room-match";
import { hashToken, messageOf, resolveSeatName } from "./room-support";
import { SlidingWindowLimiter } from "./security";
import type { ActiveRoom, RoomConnection, RoomScheduleHandle } from "./room-types";
import type { RoomRuntime } from "./room-runtime";

type QueueMessage = Extract<ClientMessage, { type: "queue" }>;

export interface RateLimitConfig {
  readonly maxActions: number;
  readonly windowMs: number;
}

export interface QueueServiceOptions {
  /** Clock forwarded to the matchmaker (default the runtime clock). */
  readonly now?: () => number;
  /** Waiting ticket TTL in ms (default `DEFAULT_TICKET_TTL_MS`). */
  readonly ticketTtlMs?: number;
  readonly newTicketId?: () => string;
  /** Injectable timer factory (default the runtime scheduler). */
  readonly schedule?: (callback: () => void, ms: number) => RoomScheduleHandle;
  /** Per-account rate limit for queue join actions (default 60 / 10 s). */
  readonly accountActionRateLimit?: RateLimitConfig;
  /** Persona queue settings; defaults to the runtime's settings (disabled by default). */
  readonly persona?: Partial<PersonaSettings>;
  /** Source of randomness for wait/persona picks (default Math.random). */
  readonly personaRandom?: () => number;
  /** Persona catalog (default `PERSONAS`); injectable for tests. */
  readonly personaCatalog?: readonly Persona[];
}

interface PendingConnection {
  readonly connection: RoomConnection;
  readonly ticketId: string;
  readonly mode: MatchMode;
}

const services = new WeakMap<RoomRuntime, QueueService>();

const DEFAULT_DECK: DeckChoice = { kind: "starter", id: "annie" };
const STUB_NOT_ALLOWED = "This action is not available yet";
export const RANKED_UNAVAILABLE_MESSAGE = "Ranked isn't available yet.";
/** How often a waiting Casual ticket retries after a full persona quota. */
export const PERSONA_RETRY_INTERVAL_MS = 10_000;
const DEFAULT_ACCOUNT_ACTION_LIMIT: RateLimitConfig = { maxActions: 60, windowMs: 10_000 };

/** Existing queue service for a runtime, if any (used by cleanup/shutdown). */
export function queueServiceFor(rt: RoomRuntime): QueueService | undefined {
  return services.get(rt);
}

/** Creates the queue service lazily on a runtime (handler and server use this). */
export function ensureQueueService(
  rt: RoomRuntime,
  options: QueueServiceOptions = {},
): QueueService {
  const existing = services.get(rt);
  if (existing !== undefined) return existing;
  return new QueueService(rt, options);
}

export class QueueService {
  private readonly rt: RoomRuntime;
  private readonly matchmaker: Matchmaker;
  private readonly schedule: (callback: () => void, ms: number) => RoomScheduleHandle;
  private readonly accountLimiter: SlidingWindowLimiter;
  private readonly connections = new Map<string, PendingConnection>();
  private readonly timers = new Map<string, RoomScheduleHandle>();
  private readonly personaTimers = new Map<string, RoomScheduleHandle>();
  private readonly personaSettings: PersonaSettings;
  private readonly personaRandom: () => number;
  private readonly personaCatalog: readonly Persona[];
  private readonly lastPersonaByPlayer = new Map<string, string>();
  private pairTimer: RoomScheduleHandle | null = null;
  private pairTimerAt: number | null = null;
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
    this.personaSettings = {
      ...rt.personaSettings,
      ...(options.persona ?? {}),
    };
    this.personaRandom = options.personaRandom ?? (() => Math.random());
    this.personaCatalog = options.personaCatalog ?? PERSONAS;
    const accountLimit = options.accountActionRateLimit ?? DEFAULT_ACCOUNT_ACTION_LIMIT;
    this.accountLimiter = new SlidingWindowLimiter(accountLimit.maxActions, accountLimit.windowMs);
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

    const mode: MatchMode = message.mode ?? "casual";
    const accountId = connection.accountId;
    if (mode === "ranked" && accountId === undefined) {
      rt.sendError(connection, "account_required", "Sign in to play Ranked");
      return;
    }
    if (mode === "ranked" && connection.accountBeta === false) {
      rt.sendError(connection, "not_allowed", RANKED_UNAVAILABLE_MESSAGE);
      return;
    }
    if (accountId !== undefined && !this.accountLimiter.allow(accountId, rt.now())) {
      rt.sendError(connection, "rate_limited", "Too many queue actions; slow down");
      return;
    }

    let ownRating: RankedProfileView | undefined;
    let ownRatingValue: number | undefined;
    if (mode === "ranked" && accountId !== undefined && connection.accountBeta !== false) {
      const season = seasonFor(rt.now());
      try {
        const profile =
          (await rt.store.getRankedProfile(accountId, season)) ??
          freshRankedProfile(accountId, season);
        ownRating = rankedProfileView(profile);
        ownRatingValue = profile.rating;
      } catch (error) {
        rt.onError(error);
        if (mode === "ranked") {
          rt.sendError(connection, "storage_error", "Ranked rating is unavailable; try again");
          return;
        }
      }
    }

    const seatName = resolveSeatName(message.name, connection.displayName);
    let result;
    try {
      result = await this.matchmaker.enqueue({
        playerId: connection.id,
        ...(accountId === undefined ? {} : { accountId }),
        ...(seatName === undefined ? {} : { name: seatName }),
        deck: message.deck ?? DEFAULT_DECK,
        mode,
        ...(ownRatingValue === undefined ? {} : { rating: ownRatingValue }),
      });
    } catch (error) {
      if (error instanceof DeckChoiceError) {
        rt.sendDeckError(connection, error.message, error.issues);
        return;
      }
      if (error instanceof MatchmakerError) {
        rt.sendError(connection, error.code, error.message);
        return;
      }
      rt.onError(error);
      rt.sendError(connection, "internal_error", "Matchmaking could not be started");
      return;
    }

    for (const expired of result.expired) this.notifyExpired(rt, expired, connection.id);

    if (result.created || !this.connections.has(connection.id)) {
      this.clearTimer(result.ticket.id);
      this.connections.set(connection.id, {
        connection,
        ticketId: result.ticket.id,
        mode: result.ticket.mode,
      });
      this.scheduleExpiry(rt, result.ticket.id, result.ticket.expiresAt);
    }

    const stillWaiting = this.matchmaker.ticketFor(connection.id)?.id === result.ticket.id;
    if (stillWaiting) {
      const position = this.matchmaker.positionFor(connection.id) ?? 1;
      rt.send(connection, {
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "waiting",
        mode: result.ticket.mode,
        position,
        ...(ownRating === undefined ? {} : { rating: ownRating }),
      });
      if (result.ticket.mode === "casual" && this.personaSettings.enabled) {
        this.schedulePersonaTimer(rt, result.ticket);
      }
    }

    if (result.match !== null) await this.startMatchedRoom(rt, result.match);
    await this.drainMatches(rt);
    this.reschedulePairTimer(rt);
  }

  handleCancel(rt: RoomRuntime, connection: RoomConnection): void {
    const entry = this.connections.get(connection.id);
    const mode = entry?.mode ?? "casual";
    if (entry !== undefined) {
      this.clearTimer(entry.ticketId);
      this.clearPersonaTimer(entry.ticketId);
      this.matchmaker.cancel(connection.id);
      this.connections.delete(connection.id);
    }
    rt.send(connection, {
      type: "queue",
      v: PROTOCOL_VERSION,
      state: "cancelled",
      mode,
    });
    this.reschedulePairTimer(rt);
  }

  /** Removes a closed socket's waiting ticket and timer. */
  onConnectionClosed(connection: RoomConnection): void {
    const entry = this.connections.get(connection.id);
    if (entry === undefined) return;
    this.clearTimer(entry.ticketId);
    this.clearPersonaTimer(entry.ticketId);
    this.matchmaker.cancel(connection.id);
    this.connections.delete(connection.id);
    this.reschedulePairTimer(this.rt);
  }

  /** Cancels every waiting ticket and timer on server shutdown. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearPairTimer();
    for (const handle of this.timers.values()) handle.cancel();
    this.timers.clear();
    for (const handle of this.personaTimers.values()) handle.cancel();
    this.personaTimers.clear();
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
    this.reschedulePairTimer(rt);
  }

  private notifyExpired(rt: RoomRuntime, ticket: MatchmakerTicket, keepPlayerId?: string): void {
    this.clearTimer(ticket.id);
    this.clearPersonaTimer(ticket.id);
    const entry = this.connections.get(ticket.playerId);
    if (entry === undefined || entry.ticketId !== ticket.id) return;
    this.connections.delete(ticket.playerId);
    if (ticket.playerId === keepPlayerId) return;
    rt.send(entry.connection, {
      type: "queue",
      v: PROTOCOL_VERSION,
      state: "cancelled",
      mode: ticket.mode,
    });
  }

  private clearTimer(ticketId: string): void {
    const handle = this.timers.get(ticketId);
    if (handle === undefined) return;
    handle.cancel();
    this.timers.delete(ticketId);
  }

  private clearPersonaTimer(ticketId: string): void {
    const handle = this.personaTimers.get(ticketId);
    if (handle === undefined) return;
    handle.cancel();
    this.personaTimers.delete(ticketId);
  }

  private schedulePersonaTimer(rt: RoomRuntime, ticket: MatchmakerTicket): void {
    if (!this.personaSettings.enabled) return;
    if (ticket.mode !== "casual") return;
    if (this.personaTimers.has(ticket.id)) return;
    const min = Math.max(
      0,
      Math.min(this.personaSettings.waitMinMs, this.personaSettings.waitMaxMs),
    );
    const max = Math.max(min, this.personaSettings.waitMaxMs);
    const sample = Math.min(1, Math.max(0, this.personaRandom()));
    const waitMs = Math.round(min + (max - min) * sample);
    const dueAt = ticket.enqueuedAt + waitMs;
    const delay = Math.max(0, dueAt - rt.now());
    const handle = this.schedule(() => {
      this.personaTimers.delete(ticket.id);
      if (this.closed) return;
      void rt
        .enqueue(async () => {
          if (this.closed) return;
          await this.handlePersonaDeadline(rt, ticket);
        })
        .catch((error: unknown) => {
          rt.onError(error);
        });
    }, delay);
    this.personaTimers.set(ticket.id, handle);
  }

  private schedulePersonaRetry(rt: RoomRuntime, ticket: MatchmakerTicket): void {
    if (!this.personaSettings.enabled) return;
    if (ticket.mode !== "casual") return;
    if (this.personaTimers.has(ticket.id)) return;
    const handle = this.schedule(() => {
      this.personaTimers.delete(ticket.id);
      if (this.closed) return;
      void rt
        .enqueue(async () => {
          if (this.closed) return;
          await this.handlePersonaDeadline(rt, ticket);
        })
        .catch((error: unknown) => {
          rt.onError(error);
        });
    }, PERSONA_RETRY_INTERVAL_MS);
    this.personaTimers.set(ticket.id, handle);
  }

  private activePersonaMatches(rt: RoomRuntime): number {
    let active = 0;
    for (const room of rt.roomsByCode.values()) {
      if (room.status !== "playing") continue;
      if (rt.personaSeats(room).length > 0) active += 1;
    }
    return active;
  }

  private busyPersonaIds(rt: RoomRuntime): Set<string> {
    const busy = new Set<string>();
    for (const room of rt.roomsByCode.values()) {
      if (room.status !== "playing") continue;
      for (const seat of rt.personaSeats(room)) {
        const personaId = room.seats[seat]?.personaId;
        if (personaId !== undefined) busy.add(personaId);
      }
    }
    return busy;
  }

  private personaPlayerKey(ticket: MatchmakerTicket): string {
    return ticket.accountId !== undefined
      ? `account:${ticket.accountId}`
      : `guest:${ticket.name.trim().toLowerCase()}`;
  }

  private async handlePersonaDeadline(rt: RoomRuntime, ticket: MatchmakerTicket): Promise<void> {
    if (!this.personaSettings.enabled) return;
    const now = rt.now();
    const current = this.matchmaker.ticketFor(ticket.playerId);
    if (current === null || current.id !== ticket.id) return;
    const entry = this.connections.get(ticket.playerId);
    if (entry === undefined || entry.ticketId !== ticket.id) return;

    // Humans always pair first: if another Casual human is waiting, try to pair
    // them and leave this ticket in the queue instead of creating a persona room.
    const otherHumans = this.matchmaker
      .tickets()
      .filter(
        (other) => other.id !== ticket.id && other.mode === "casual" && other.expiresAt > now,
      );
    if (otherHumans.length > 0) {
      const match = this.matchmaker.takeMatch(now);
      if (match !== null) {
        await this.startMatchedRoom(rt, match);
        await this.drainMatches(rt);
        return;
      }
      this.schedulePersonaRetry(rt, ticket);
      return;
    }

    if (this.activePersonaMatches(rt) >= this.personaSettings.maxConcurrentMatches) {
      // Quota full: the ticket keeps waiting and retries every 10 s.
      this.schedulePersonaRetry(rt, ticket);
      return;
    }

    const playerKey = this.personaPlayerKey(ticket);
    const lastPersonaId = this.lastPersonaByPlayer.get(playerKey);
    const persona = pickPersona({
      personas: this.personaCatalog,
      now,
      ...(lastPersonaId === undefined ? {} : { lastPersonaId }),
      busyPersonaIds: this.busyPersonaIds(rt),
      random: this.personaRandom,
    });
    if (persona === null) {
      this.schedulePersonaRetry(rt, ticket);
      return;
    }

    let personaDeck: ResolvedDeck;
    try {
      personaDeck = await resolveDeckChoice(
        {
          kind: "list",
          list: personaDeckList(persona),
          cosmetics: normalizeSeatCosmetics({ cardback: persona.cardBack }),
        },
        { deckName: persona.nick },
      );
    } catch (error) {
      rt.onError(error);
      this.schedulePersonaRetry(rt, ticket);
      return;
    }

    // Re-check under the serialized queue task: a human pairing or a cancel
    // may have landed while the deck was resolving.
    const currentAfter = this.matchmaker.ticketFor(ticket.playerId);
    const entryAfter = this.connections.get(ticket.playerId);
    if (
      currentAfter === null ||
      currentAfter.id !== ticket.id ||
      entryAfter === undefined ||
      entryAfter.ticketId !== ticket.id ||
      this.closed
    ) {
      return;
    }

    this.matchmaker.cancel(ticket.playerId);
    this.clearTimer(ticket.id);
    this.clearPersonaTimer(ticket.id);
    this.connections.delete(ticket.playerId);

    const humanToken = rt.newToken();
    const personaToken = rt.newToken();
    const seats = {
      p1: {
        name: ticket.name,
        tokenHash: hashToken(humanToken),
        ...(ticket.accountId === undefined ? {} : { accountId: ticket.accountId }),
      },
      p2: {
        name: persona.nick,
        tokenHash: hashToken(personaToken),
        personaId: persona.id,
      },
    };
    let record: RoomRecord | null = null;
    for (let attempt = 0; attempt < 20 && record === null; attempt += 1) {
      const code = rt.newCode();
      try {
        record = await rt.store.createRoom({
          code,
          hostSeat: "p1",
          seats,
          mode: "casual",
        });
      } catch (error) {
        if (messageOf(error).includes("already exists")) continue;
        rt.onError(error);
        rt.sendError(entryAfter.connection, "storage_error", "The match could not be created");
        return;
      }
    }
    if (record === null) {
      rt.sendError(entryAfter.connection, "storage_error", "Could not allocate a unique room code");
      return;
    }

    const room: ActiveRoom = {
      record,
      seats,
      conns: {},
      ready: {},
      resolvedDecks: { p1: ticket.deck, p2: personaDeck },
      invalidDecks: {},
      seed: undefined,
      status: "lobby",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
    };
    rt.roomsByCode.set(record.code, room);
    rt.bindClient(entryAfter.connection, room, "p1");

    try {
      await startMatch(rt, room);
    } catch (error) {
      rt.onError(error);
      rt.detachClient(entryAfter.connection);
      rt.roomsByCode.delete(record.code);
      rt.sendError(entryAfter.connection, "storage_error", "The match could not be started");
      return;
    }

    this.lastPersonaByPlayer.set(playerKey, persona.id);
    rt.logger.info("persona_match_started", {
      roomCode: record.code,
      matchId: room.session?.matchId ?? null,
      seat: "p2",
      personaId: persona.id,
      nick: persona.nick,
      deckId: persona.tournamentDeckId,
      mode: "casual",
    });
    rt.notifySeatConnected(room, "p1");
    rt.send(entryAfter.connection, {
      type: "queue",
      v: PROTOCOL_VERSION,
      state: "matched",
      mode: "casual",
      roomCode: record.code,
      seat: "p1",
      token: humanToken,
    });
  }

  private clearPairTimer(): void {
    if (this.pairTimer === null) return;
    this.pairTimer.cancel();
    this.pairTimer = null;
    this.pairTimerAt = null;
  }

  private reschedulePairTimer(rt: RoomRuntime): void {
    if (this.closed) {
      this.clearPairTimer();
      return;
    }
    const next = this.matchmaker.nextPairAt(rt.now());
    if (next === null) {
      this.clearPairTimer();
      return;
    }
    if (this.pairTimer !== null && this.pairTimerAt === next) return;
    this.clearPairTimer();
    this.pairTimerAt = next;
    this.pairTimer = this.schedule(
      () => {
        this.pairTimer = null;
        this.pairTimerAt = null;
        if (this.closed) return;
        void rt
          .enqueue(async () => {
            if (this.closed) return;
            await this.drainMatches(rt);
            this.reschedulePairTimer(rt);
          })
          .catch((error: unknown) => {
            rt.onError(error);
          });
      },
      Math.max(0, next - rt.now()),
    );
  }

  private async drainMatches(rt: RoomRuntime): Promise<void> {
    for (;;) {
      const match = this.matchmaker.takeMatch();
      if (match === null) return;
      await this.startMatchedRoom(rt, match);
    }
  }

  private async startMatchedRoom(rt: RoomRuntime, match: MatchmakerMatch): Promise<void> {
    const p1Connection = this.connections.get(match.p1.playerId)?.connection;
    const p2Connection = this.connections.get(match.p2.playerId)?.connection;
    for (const ticket of [match.p1, match.p2]) {
      this.clearTimer(ticket.id);
      this.clearPersonaTimer(ticket.id);
      const entry = this.connections.get(ticket.playerId);
      if (entry !== undefined && entry.ticketId === ticket.id) {
        this.connections.delete(ticket.playerId);
      }
    }

    if (
      match.mode === "ranked" &&
      (match.p1.accountId === undefined ||
        match.p2.accountId === undefined ||
        match.p1.accountId === match.p2.accountId)
    ) {
      this.sendMatchError(
        rt,
        p1Connection,
        p2Connection,
        "account_required",
        "Ranked matches need two signed-in accounts",
      );
      return;
    }

    const tokenP1 = rt.newToken();
    const tokenP2 = rt.newToken();
    const seats = {
      p1: {
        name: match.p1.name,
        tokenHash: hashToken(tokenP1),
        ...(match.p1.accountId === undefined ? {} : { accountId: match.p1.accountId }),
      },
      p2: {
        name: match.p2.name,
        tokenHash: hashToken(tokenP2),
        ...(match.p2.accountId === undefined ? {} : { accountId: match.p2.accountId }),
      },
    };
    let record: RoomRecord | null = null;
    for (let attempt = 0; attempt < 20 && record === null; attempt += 1) {
      const code = rt.newCode();
      try {
        record = await rt.store.createRoom({
          code,
          hostSeat: "p1",
          seats,
          mode: match.mode,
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
      seats,
      conns: {},
      ready: {},
      resolvedDecks: { p1: match.p1.deck, p2: match.p2.deck },
      invalidDecks: {},
      seed: undefined,
      status: "lobby",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
      ...(match.mode === "ranked"
        ? {
            ratings: {
              ...(match.p1.rating === undefined ? {} : { p1: match.p1.rating }),
              ...(match.p2.rating === undefined ? {} : { p2: match.p2.rating }),
            },
          }
        : {}),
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

    const matchedRatings =
      match.mode === "ranked"
        ? {
            ...(match.p1.rating === undefined ? {} : { p1: match.p1.rating }),
            ...(match.p2.rating === undefined ? {} : { p2: match.p2.rating }),
          }
        : undefined;
    if (p1Connection !== undefined) {
      rt.notifySeatConnected(room, "p1");
      rt.send(p1Connection, {
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "matched",
        mode: match.mode,
        roomCode: record.code,
        seat: "p1",
        token: tokenP1,
        ...(matchedRatings === undefined ? {} : { ratings: matchedRatings }),
      });
    }
    if (p2Connection !== undefined) {
      rt.notifySeatConnected(room, "p2");
      rt.send(p2Connection, {
        type: "queue",
        v: PROTOCOL_VERSION,
        state: "matched",
        mode: match.mode,
        roomCode: record.code,
        seat: "p2",
        token: tokenP2,
        ...(matchedRatings === undefined ? {} : { ratings: matchedRatings }),
      });
    }
  }

  private sendMatchError(
    rt: RoomRuntime,
    p1: RoomConnection | undefined,
    p2: RoomConnection | undefined,
    code: "storage_error" | "account_required",
    message: string,
  ): void {
    if (p1 !== undefined) rt.sendError(p1, code, message);
    if (p2 !== undefined) rt.sendError(p2, code, message);
  }
}
