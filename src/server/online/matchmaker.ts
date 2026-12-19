/**
 * Matchmaking simples em memória (F7 I8a, seção 12 de
 * docs/online-architecture.md).
 *
 * O `Matchmaker` mantém tickets de espera, valida o deck pelo
 * `resolveDeckChoice` (decks.ts, sem modificá-lo) e pareia em ordem FIFO
 * determinística dois jogadores distintos, devolvendo o par para o chamador
 * criar a sala. Sem rede, storage, timers ou relógio global: tempo vem de
 * `now` injetado e ids de `newTicketId`. Sem wiring em server.ts/rooms.ts
 * nesta sub-issue.
 */

import {
  resolveDeckChoice,
  type DeckChoice,
  type ResolveDeckOptions,
  type ResolvedDeck,
} from "@/lib/sim/online";

export const DEFAULT_TICKET_TTL_MS = 60_000;

export interface MatchmakerOptions {
  /** Clock in ms for enqueue timestamps, expiry and `matchedAt` (default `Date.now`). */
  readonly now?: () => number;
  /** How long a waiting ticket stays valid in ms (default 60 s). */
  readonly ticketTtlMs?: number;
  /** Ticket id generator (default monotonic `ticket-N`). */
  readonly newTicketId?: () => string;
  /** Options forwarded to `resolveDeckChoice` (catalog, saved-deck lookup, owner). */
  readonly deckOptions?: ResolveDeckOptions;
}

export interface MatchmakerEnqueueInput {
  /** Stable player identity; at most one pending ticket per player. */
  readonly playerId: string;
  /** Display name shown to the opponent once matched (default "Player"). */
  readonly name?: string;
  /** Deck choice validated through `resolveDeckChoice` before queueing. */
  readonly deck: DeckChoice;
}

export interface MatchmakerTicket {
  readonly id: string;
  readonly playerId: string;
  readonly name: string;
  readonly deck: ResolvedDeck;
  readonly enqueuedAt: number;
  readonly expiresAt: number;
}

export interface MatchmakerMatch {
  /** Oldest waiting ticket (enqueued first). */
  readonly p1: MatchmakerTicket;
  /** Newly enqueued ticket. */
  readonly p2: MatchmakerTicket;
  readonly matchedAt: number;
}

export interface MatchmakerEnqueueResult {
  readonly ticket: MatchmakerTicket;
  /** False when the player already had a pending ticket, returned unchanged. */
  readonly created: boolean;
  /** Pair when this enqueue completed a match; the caller creates the room. */
  readonly match: MatchmakerMatch | null;
  /** Expired tickets removed during this enqueue, so the caller can notify them. */
  readonly expired: readonly MatchmakerTicket[];
}

export class Matchmaker {
  private readonly now: () => number;
  private readonly ticketTtlMs: number;
  private readonly newTicketId: () => string;
  private readonly deckOptions: ResolveDeckOptions;
  private readonly queue: MatchmakerTicket[] = [];
  private ticketCounter = 0;

  constructor(options: MatchmakerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.ticketTtlMs = options.ticketTtlMs ?? DEFAULT_TICKET_TTL_MS;
    this.newTicketId = options.newTicketId ?? (() => `ticket-${++this.ticketCounter}`);
    this.deckOptions = options.deckOptions ?? {};
  }

  /** Waiting tickets still in the queue (expired ones leave on `expire`/`enqueue`/`cancel`). */
  get pendingCount(): number {
    return this.queue.length;
  }

  /** Waiting tickets in enqueue order (oldest first); expired ones stay until purged. */
  tickets(): readonly MatchmakerTicket[] {
    return [...this.queue];
  }

  ticketFor(playerId: string): MatchmakerTicket | null {
    return this.queue.find((ticket) => ticket.playerId === playerId) ?? null;
  }

  /**
   * Validates the deck, queues a ticket for the player (idempotent per
   * `playerId`) and pairs the oldest distinct waiting player when possible.
   * Any deck failure throws `DeckChoiceError` (`code: "invalid_deck"`) without
   * touching the queue.
   */
  async enqueue(input: MatchmakerEnqueueInput): Promise<MatchmakerEnqueueResult> {
    const playerId = input.playerId;
    if (playerId.trim() === "") throw new Error("A player id is required");

    const deck = await resolveDeckChoice(input.deck, this.deckOptions);
    const now = this.now();
    const expired = this.purgeExpired(now);

    const existing = this.queue.find((ticket) => ticket.playerId === playerId);
    if (existing !== undefined) {
      return { ticket: existing, created: false, match: null, expired };
    }

    const trimmedName = input.name?.trim();
    const ticket: MatchmakerTicket = {
      id: this.newTicketId(),
      playerId,
      name: trimmedName === undefined || trimmedName === "" ? "Player" : trimmedName,
      deck,
      enqueuedAt: now,
      expiresAt: now + this.ticketTtlMs,
    };
    this.queue.push(ticket);
    const match = this.takePair(now);
    return { ticket, created: true, match, expired };
  }

  /** Removes and returns the player's waiting ticket, or null if absent/expired. */
  cancel(playerId: string): MatchmakerTicket | null {
    const index = this.queue.findIndex((ticket) => ticket.playerId === playerId);
    if (index === -1) return null;
    const [removed] = this.queue.splice(index, 1);
    if (removed === undefined) return null;
    return removed.expiresAt <= this.now() ? null : removed;
  }

  /** Removes expired waiting tickets and returns them in enqueue order. */
  expire(): MatchmakerTicket[] {
    return this.purgeExpired(this.now());
  }

  private purgeExpired(now: number): MatchmakerTicket[] {
    const expired: MatchmakerTicket[] = [];
    for (let index = this.queue.length - 1; index >= 0; index -= 1) {
      const ticket = this.queue[index]!;
      if (ticket.expiresAt <= now) {
        expired.unshift(ticket);
        this.queue.splice(index, 1);
      }
    }
    return expired;
  }

  /** Deterministic FIFO pair: oldest ticket first, never the same player twice. */
  private takePair(now: number): MatchmakerMatch | null {
    for (let older = 0; older < this.queue.length; older += 1) {
      const p1 = this.queue[older]!;
      for (let newer = older + 1; newer < this.queue.length; newer += 1) {
        const p2 = this.queue[newer]!;
        if (p2.playerId === p1.playerId) continue;
        this.queue.splice(newer, 1);
        this.queue.splice(older, 1);
        return { p1, p2, matchedAt: now };
      }
    }
    return null;
  }
}
