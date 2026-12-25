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
  BASE_RATING,
  DeckChoiceError,
  PROTOCOL_VERSION,
  ReplayDriftError,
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
  personaDeckName,
  personaTournamentDeck,
  personaRankedId,
  pickPersona,
  type Persona,
  type PersonaSettings,
} from "./personas";
import {
  Matchmaker,
  MatchmakerError,
  sameQueue,
  type MatchmakerMatch,
  type MatchmakerTicket,
} from "./matchmaker";
import type { PersonaPreparation } from "./persona-profiles";
import { PersonaTables } from "./persona-tables";
import { startMatch } from "./room-match";
import { hashToken, messageOf, resolveSeatName } from "./room-support";
import { SlidingWindowLimiter } from "./security";
import type { ActiveRoom, RoomConnection, RoomScheduleHandle } from "./room-types";
import { RoomRestoreError, type RoomRuntime } from "./room-runtime";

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

interface PreparedPersona extends PersonaPreparation {
  readonly persona: Persona;
  readonly nick: string;
  readonly deck: ResolvedDeck;
}

const services = new WeakMap<RoomRuntime, QueueService>();

const DEFAULT_DECK: DeckChoice = { kind: "starter", id: "annie" };
const STUB_NOT_ALLOWED = "This action is not available yet";
export const RANKED_UNAVAILABLE_MESSAGE = "Ranked isn't available yet.";
/** How often a waiting Casual ticket retries after a full persona quota. */
export const PERSONA_RETRY_INTERVAL_MS = 10_000;
const DEFAULT_ACCOUNT_ACTION_LIMIT: RateLimitConfig = { maxActions: 60, windowMs: 10_000 };

/** The room fields of a ticket's format (#1487); nothing for a single game. */
function seriesRoom(bestOf: 3 | undefined): Pick<RoomRecord, "series"> {
  return bestOf === undefined ? {} : { series: { bestOf, state: null } };
}

/** Tells a socket that understands series that its ticket is a best of 3 (#1488). */
function formatOf(connection: RoomConnection, bestOf: 3 | undefined): { readonly bestOf?: 3 } {
  return connection.series === true && bestOf !== undefined ? { bestOf } : {};
}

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
  /** Tickets whose persona is being read outside the control queue (#1356). */
  private readonly preparingTickets = new Set<string>();
  private readonly personaSettings: PersonaSettings;
  private readonly personaRandom: () => number;
  private readonly personaCatalog: readonly Persona[];
  private readonly now: () => number;
  private readonly personaTables: PersonaTables;
  private readonly unsubscribeFinished: () => void;
  private readonly lastPersonaByPlayer = new Map<string, string>();
  private personaSchemaState: "unknown" | "ready" = "unknown";
  private personaSchemaMissingLogged = false;
  private personaSchemaPromise: Promise<boolean> | null = null;
  private pairTimer: RoomScheduleHandle | null = null;
  private pairTimerAt: number | null = null;
  private closed = false;

  constructor(rt: RoomRuntime, options: QueueServiceOptions = {}) {
    this.rt = rt;
    const now = options.now ?? rt.now;
    this.now = now;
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
    this.personaTables = new PersonaTables({
      now,
      schedule: this.schedule,
      maxTables: this.personaSettings.enabled ? this.personaSettings.tables : 0,
      catalog: this.personaCatalog,
      random: this.personaRandom,
      onError: (error) => rt.onError(error),
      enqueue: (task) => rt.enqueue(task).then(() => undefined),
      ensureSchema: () => this.personaSchemaReady(rt),
      paused: () => rt.personaTablesPaused(),
      waitingHumans: () => this.waitingHumanCount(),
      busyPersonaIds: () => this.busyPersonaIds(rt),
      restoreTables: () => this.restorePersonaTables(rt),
      createTable: (p1, p2, mode) => this.createPersonaTableRoom(rt, p1, p2, mode),
      track: (work) => rt.trackBackground(work),
      isTableRoom: (room) => this.isPersonaTableRoom(room),
      currentRoom: (code) => rt.roomsByCode.get(code),
    });
    // A finished table frees a slot; a finished person match may lift the pause.
    this.unsubscribeFinished = rt.addMatchFinishedListener(() => this.personaTables.refresh());
    services.set(rt, this);
    if (this.personaSettings.enabled) this.personaTables.start();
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
    // #1487: with the switch on, Ranked is best of 3 whatever the page asked for.
    const bestOf = mode === "ranked" && rt.rankedBestOf3 ? 3 : message.bestOf;
    if (bestOf === 3 && connection.series !== true) {
      rt.sendError(
        connection,
        "not_allowed",
        mode === "ranked" && rt.rankedBestOf3
          ? "Reload the page to play Ranked"
          : "Reload the page to play best of 3",
      );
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
        ...(bestOf === undefined ? {} : { bestOf }),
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
        ...formatOf(connection, result.ticket.bestOf),
      });
      if (this.personaModeAllowed(result.ticket.mode)) {
        this.schedulePersonaTimer(rt, result.ticket);
      }
    }

    if (result.match !== null) await this.startMatchedRoom(rt, result.match);
    await this.drainMatches(rt);
    this.reschedulePairTimer(rt);
    this.personaTables.refresh();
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
    this.personaTables.refresh();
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
    this.personaTables.refresh();
  }

  /** Cancels every waiting ticket and timer on server shutdown. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribeFinished();
    this.personaTables.close();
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
    this.personaTables.refresh();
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
    if (!this.personaModeAllowed(ticket.mode)) return;
    if (this.personaTimers.has(ticket.id) || this.preparingTickets.has(ticket.id)) return;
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
    if (!this.personaModeAllowed(ticket.mode)) return;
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

  private personaModeAllowed(mode: MatchMode): boolean {
    if (!this.personaSettings.enabled) return false;
    if (mode === "casual") return true;
    return mode === "ranked" && this.personaSettings.rankedMatches;
  }

  private isPersonaTableRoom(room: ActiveRoom): boolean {
    return room.seats.p1?.personaId !== undefined && room.seats.p2?.personaId !== undefined;
  }

  /** Playing matches that pair at least one human with at least one persona. */
  private activeHumanPersonaMatches(rt: RoomRuntime): number {
    let active = 0;
    for (const room of rt.roomsByCode.values()) {
      if (room.status !== "playing") continue;
      if (rt.personaSeats(room).length === 0) continue;
      if (this.isPersonaTableRoom(room)) continue;
      active += 1;
    }
    return active;
  }

  private waitingHumanCount(): number {
    const now = this.now();
    return this.matchmaker.tickets().filter((ticket) => ticket.expiresAt > now).length;
  }

  /**
   * Migration 0016 readiness (#1317): true once `personas` exists, false while
   * it is missing (then tables and Ranked persona matches stay off; human queue
   * keeps working). Errors are reported and treated as not ready.
   */
  private async personaSchemaReady(rt: RoomRuntime): Promise<boolean> {
    if (this.personaSchemaState === "ready") return true;
    if (this.personaSchemaPromise !== null) return this.personaSchemaPromise;
    const check = (async () => {
      try {
        const ready = (await rt.store.personaSchemaReady?.()) ?? true;
        if (ready) {
          this.personaSchemaState = "ready";
          return true;
        }
        if (!this.personaSchemaMissingLogged) {
          this.personaSchemaMissingLogged = true;
          rt.logger.warn("persona_schema_missing", {
            reason:
              "migration 0016 not applied; persona tables and Ranked persona matches stay off",
          });
        }
        return false;
      } catch (error) {
        rt.onError(error);
        return false;
      } finally {
        this.personaSchemaPromise = null;
      }
    })();
    this.personaSchemaPromise = check;
    return check;
  }

  /**
   * O deck da próxima partida da persona. Ela só troca (#1318) entre partidas,
   * na preparação (`PersonaProfiles.prepare`), nunca numa sala já jogando.
   */
  private resolvePersonaDeck(persona: Persona, deckId: string, bestOf?: 3): Promise<ResolvedDeck> {
    const list = personaDeckList(persona, deckId);
    // In a best of 3 the sideboard count is public, so a persona brings one (#1487).
    const sideboard = personaTournamentDeck(persona, deckId).sideboard;
    return resolveDeckChoice(
      {
        kind: "list",
        list: bestOf === undefined || sideboard === undefined ? list : { ...list, sideboard },
        cosmetics: normalizeSeatCosmetics({ cardback: persona.cardBack }),
      },
      { deckName: personaDeckName(personaTournamentDeck(persona, deckId)) },
    );
  }

  /**
   * Banco e deck da persona, fora das filas do servidor (#1356). `null` sem
   * nick: a persona não joga.
   */
  private async preparePersona(
    rt: RoomRuntime,
    persona: Persona,
    bestOf?: 3,
    againstPerson = false,
  ): Promise<PreparedPersona | null> {
    const preparation = await rt.personaProfiles.prepare(persona, againstPerson);
    const nick = rt.personaProfiles.nickOf(persona.id);
    if (nick === null) {
      rt.logger.warn("persona_nick_unavailable", { personaId: persona.id });
      return null;
    }
    return {
      persona,
      nick,
      ...preparation,
      deck: await this.resolvePersonaDeck(persona, preparation.deckId, bestOf),
    };
  }

  private async restorePersonaTables(rt: RoomRuntime): Promise<readonly ActiveRoom[]> {
    const restored = new Map<string, ActiveRoom>();
    for (const room of rt.roomsByCode.values()) {
      if (room.status !== "playing") continue;
      if (!this.isPersonaTableRoom(room)) continue;
      restored.set(room.record.code, room);
    }
    const listPlaying = rt.store.listPlayingRooms;
    if (listPlaying === undefined) return [...restored.values()];
    let records: readonly RoomRecord[];
    try {
      records = await listPlaying.call(rt.store);
    } catch (error) {
      rt.onError(error);
      return [...restored.values()];
    }
    for (const record of records) {
      if (record.seats.p1?.personaId === undefined || record.seats.p2?.personaId === undefined) {
        continue;
      }
      if (restored.has(record.code)) continue;
      try {
        const room = rt.roomsByCode.get(record.code) ?? (await rt.findRoom(record.code));
        if (room === null || room.status !== "playing") continue;
        if (!this.isPersonaTableRoom(room)) continue;
        restored.set(room.record.code, room);
      } catch (error) {
        if (!(error instanceof ReplayDriftError) && !(error instanceof RoomRestoreError)) {
          throw error;
        }
        rt.onError(error);
        await this.discardPersonaTable(rt, record);
      }
    }
    return [...restored.values()];
  }

  /**
   * A persona table whose match cannot be rebuilt expires at once (#1468): no
   * result, no Ranked rating and no history, and both personas are free for
   * the next table. Database errors never reach here; they retry later.
   */
  private async discardPersonaTable(rt: RoomRuntime, record: RoomRecord): Promise<void> {
    const now = rt.now();
    try {
      await rt.store.updateRoom({ ...record, updatedAt: now, expiresAt: now });
      rt.logger.info("persona_table_discarded", {
        roomCode: record.code,
        matchId: record.currentMatchId,
      });
    } catch (error) {
      rt.onError(error);
    }
  }

  private async createPersonaTableRoom(
    rt: RoomRuntime,
    p1: Persona,
    p2: Persona,
    mode: MatchMode,
  ): Promise<ActiveRoom | null> {
    const releases = [p1, p2].map((persona) => rt.personaProfiles.reserve(persona.id));
    try {
      const [first, second] = await Promise.all([
        this.preparePersona(rt, p1),
        this.preparePersona(rt, p2),
      ]);
      if (first === null || second === null) return null;
      return await rt.enqueue(() => this.startPersonaTable(rt, first, second, mode));
    } catch (error) {
      rt.onError(error);
      return null;
    } finally {
      for (const release of releases) release();
    }
  }

  private async startPersonaTable(
    rt: RoomRuntime,
    first: PreparedPersona,
    second: PreparedPersona,
    mode: MatchMode,
  ): Promise<ActiveRoom | null> {
    // A person may have arrived while the personas were being read.
    if (this.closed || this.waitingHumanCount() > 0 || rt.personaTablesPaused()) return null;
    const p1 = first.persona;
    const p2 = second.persona;
    const tokenP1 = rt.newToken();
    const tokenP2 = rt.newToken();
    const seats = {
      p1: {
        name: first.nick,
        tokenHash: hashToken(tokenP1),
        personaId: p1.id,
        personaProfile: first.profile,
      },
      p2: {
        name: second.nick,
        tokenHash: hashToken(tokenP2),
        personaId: p2.id,
        personaProfile: second.profile,
      },
    };
    let record: RoomRecord | null = null;
    for (let attempt = 0; attempt < 20 && record === null; attempt += 1) {
      const code = rt.newCode();
      try {
        record = await rt.store.createRoom({ code, hostSeat: "p1", seats, mode });
      } catch (error) {
        if (messageOf(error).includes("already exists")) continue;
        rt.onError(error);
        return null;
      }
    }
    if (record === null) {
      rt.onError(new Error("Could not allocate a unique persona table room code"));
      return null;
    }
    const room: ActiveRoom = {
      record,
      seats,
      conns: {},
      ready: {},
      resolvedDecks: { p1: first.deck, p2: second.deck },
      invalidDecks: {},
      seed: undefined,
      status: "lobby",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
    };
    rt.roomsByCode.set(record.code, room);
    try {
      await startMatch(rt, room);
    } catch (error) {
      rt.onError(error);
      rt.roomsByCode.delete(record.code);
      return null;
    }
    rt.logger.info("persona_table_started", {
      roomCode: record.code,
      matchId: room.session?.matchId ?? null,
      p1PersonaId: p1.id,
      p2PersonaId: p2.id,
      mode,
    });
    return room;
  }

  private busyPersonaIds(rt: RoomRuntime): Set<string> {
    const busy = new Set<string>(rt.personaProfiles.reservedIds());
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

  /**
   * People always pair first: with another person of the same mode waiting,
   * pairs them (or leaves this ticket in the queue) instead of creating a
   * persona room. `true` when the persona must stay out.
   */
  private async yieldToPeople(rt: RoomRuntime, ticket: MatchmakerTicket): Promise<boolean> {
    const now = rt.now();
    const waiting = this.matchmaker
      .tickets()
      .some((other) => other.id !== ticket.id && sameQueue(other, ticket) && other.expiresAt > now);
    if (!waiting) return false;
    const match = this.matchmaker.takeMatch(now);
    if (match === null) {
      this.schedulePersonaRetry(rt, ticket);
      return true;
    }
    await this.startMatchedRoom(rt, match);
    await this.drainMatches(rt);
    return true;
  }

  /** The connection still waiting on this ticket, or null. */
  private waitingEntry(ticket: MatchmakerTicket): PendingConnection | null {
    const current = this.matchmaker.ticketFor(ticket.playerId);
    if (current === null || current.id !== ticket.id) return null;
    const entry = this.connections.get(ticket.playerId);
    return entry === undefined || entry.ticketId !== ticket.id ? null : entry;
  }

  /**
   * Picks the persona for a waiting ticket. Its profile and deck are read
   * outside the control queue (#1356), so a slow database never delays people;
   * the room is created back inside the queue.
   */
  private async handlePersonaDeadline(rt: RoomRuntime, ticket: MatchmakerTicket): Promise<void> {
    if (!this.personaModeAllowed(ticket.mode)) return;
    if (this.preparingTickets.has(ticket.id)) return;
    if (this.waitingEntry(ticket) === null) return;
    if (await this.yieldToPeople(rt, ticket)) return;

    if (ticket.mode === "ranked" && !(await this.personaSchemaReady(rt))) {
      this.schedulePersonaRetry(rt, ticket);
      return;
    }

    const matches = this.activeHumanPersonaMatches(rt) + this.preparingTickets.size;
    if (matches >= this.personaSettings.maxConcurrentMatches) {
      // Quota full: the ticket keeps waiting and retries every 10 s.
      this.schedulePersonaRetry(rt, ticket);
      return;
    }

    this.preparingTickets.add(ticket.id);
    let release = (): void => {};
    const done = (): void => {
      this.preparingTickets.delete(ticket.id);
      release();
    };
    rt.trackBackground(
      rt.personaProfiles
        .currentDecks()
        .then(async (decks) => {
          // A escolha (#1501) volta à fila: quem está livre pode ter mudado.
          const persona = await rt.enqueue(async () => {
            const chosen = this.pickOpponent(rt, ticket, decks);
            if (chosen !== null) release = rt.personaProfiles.reserve(chosen.id);
            return chosen;
          });
          const rating =
            persona !== null && ticket.mode === "ranked"
              ? this.personaRating(rt, persona)
              : undefined;
          const [prepared, personaRating] = await Promise.all([
            persona === null ? null : this.preparePersona(rt, persona, ticket.bestOf, true),
            rating,
          ]);
          await rt.enqueue(async () => {
            done();
            if (prepared === null) {
              if (this.waitingEntry(ticket) !== null) this.schedulePersonaRetry(rt, ticket);
              return;
            }
            await this.startPersonaMatch(rt, ticket, prepared, personaRating);
          });
        })
        .catch((error: unknown) => {
          done();
          rt.onError(error);
          if (!this.closed && this.waitingEntry(ticket) !== null) {
            this.schedulePersonaRetry(rt, ticket);
          }
        }),
    );
  }

  /** Quem enfrenta esta pessoa: uma das mais fortes livres (#1501). */
  private pickOpponent(
    rt: RoomRuntime,
    ticket: MatchmakerTicket,
    decks: Readonly<Record<string, string>>,
  ): Persona | null {
    const lastPersonaId = this.lastPersonaByPlayer.get(this.personaPlayerKey(ticket));
    return pickPersona({
      personas: this.personaCatalog,
      now: rt.now(),
      ...(lastPersonaId === undefined ? {} : { lastPersonaId }),
      busyPersonaIds: this.busyPersonaIds(rt),
      deckOf: (persona) => decks[persona.id] ?? persona.tournamentDeckId,
      random: this.personaRandom,
    });
  }

  /** `undefined` when the rating cannot be read in time: it is only shown. */
  private personaRating(rt: RoomRuntime, persona: Persona): Promise<number | undefined> {
    return rt.personaProfiles.withTimeout<number | undefined>(
      persona.id,
      async () => {
        const profile = await rt.store.getRankedProfile(
          personaRankedId(persona.id),
          seasonFor(rt.now()),
        );
        return profile?.rating ?? BASE_RATING;
      },
      () => undefined,
    );
  }

  private async startPersonaMatch(
    rt: RoomRuntime,
    ticket: MatchmakerTicket,
    prepared: PreparedPersona,
    personaRating: number | undefined,
  ): Promise<void> {
    if (this.closed) return;
    // A cancel or a pairing may have landed while the persona was being read.
    const entry = this.waitingEntry(ticket);
    if (entry === null) return;
    if (await this.yieldToPeople(rt, ticket)) return;
    const { persona } = prepared;
    const playerKey = this.personaPlayerKey(ticket);

    this.matchmaker.cancel(ticket.playerId);
    this.clearTimer(ticket.id);
    this.clearPersonaTimer(ticket.id);
    this.connections.delete(ticket.playerId);

    const ratings: Partial<Record<"p1" | "p2", number>> | undefined =
      ticket.mode === "ranked"
        ? {
            ...(ticket.rating === undefined ? {} : { p1: ticket.rating }),
            ...(personaRating === undefined ? {} : { p2: personaRating }),
          }
        : undefined;

    const humanToken = rt.newToken();
    const personaToken = rt.newToken();
    const seats = {
      p1: {
        name: ticket.name,
        tokenHash: hashToken(humanToken),
        ...(ticket.accountId === undefined ? {} : { accountId: ticket.accountId }),
      },
      p2: {
        name: prepared.nick,
        tokenHash: hashToken(personaToken),
        personaId: persona.id,
        personaProfile: prepared.profile,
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
          mode: ticket.mode,
          ...seriesRoom(ticket.bestOf),
        });
      } catch (error) {
        if (messageOf(error).includes("already exists")) continue;
        rt.onError(error);
        this.personaTables.refresh();
        rt.sendError(entry.connection, "storage_error", "The match could not be created");
        return;
      }
    }
    if (record === null) {
      this.personaTables.refresh();
      rt.sendError(entry.connection, "storage_error", "Could not allocate a unique room code");
      return;
    }

    const room: ActiveRoom = {
      record,
      seats,
      conns: {},
      ready: {},
      resolvedDecks: { p1: ticket.deck, p2: prepared.deck },
      invalidDecks: {},
      seed: undefined,
      status: "lobby",
      session: null,
      sentDefs: {},
      rematch: idleRematch(),
      ...(ratings === undefined ? {} : { ratings }),
    };
    rt.roomsByCode.set(record.code, room);
    rt.bindClient(entry.connection, room, "p1");

    try {
      await startMatch(rt, room);
    } catch (error) {
      rt.onError(error);
      rt.detachClient(entry.connection);
      rt.roomsByCode.delete(record.code);
      this.personaTables.refresh();
      rt.sendError(entry.connection, "storage_error", "The match could not be started");
      return;
    }

    this.lastPersonaByPlayer.set(playerKey, persona.id);
    rt.logger.info("persona_match_started", {
      roomCode: record.code,
      matchId: room.session?.matchId ?? null,
      seat: "p2",
      personaId: persona.id,
      nick: prepared.nick,
      deckId: prepared.deckId,
      mode: ticket.mode,
    });
    rt.notifySeatConnected(room, "p1");
    rt.send(entry.connection, {
      type: "queue",
      v: PROTOCOL_VERSION,
      state: "matched",
      mode: ticket.mode,
      roomCode: record.code,
      seat: "p1",
      token: humanToken,
      ...(ratings === undefined ? {} : { ratings }),
      ...formatOf(entry.connection, ticket.bestOf),
    });
    this.personaTables.refresh();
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
    this.personaTables.refresh();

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
          ...seriesRoom(match.p1.bestOf),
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
        ...formatOf(p1Connection, match.p1.bestOf),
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
        ...formatOf(p2Connection, match.p2.bestOf),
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
