/**
 * Matchmaking em memória (F7 I8a + F8 #1008).
 *
 * Dois modos:
 * - casual (default, compatível com o Quick match antigo): FIFO determinístico,
 *   aceita guest e conta; rating não influencia.
 * - ranked: exige `accountId` já verificado no servidor e rating do perfil da
 *   temporada; pareia pelo Elo com janela de tolerância que cresce com o tempo
 *   de espera do ticket mais antigo (sem starvation), escolhendo o par de menor
 *   diferença de rating e desempatando por ordem de entrada. Nunca pareia o
 *   mesmo socket nem a mesma conta consigo; uma conta tem no máximo um ticket.
 *   Sem aleatoriedade: tempo vem de `now` injetado e a ordem é determinística.
 *
 * Sem rede, storage, timers ou relógio global: `nextPairAt` informa ao chamador
 * quando reavaliar pares ranked que passam a caber na janela; o `QueueService`
 * agenda esse timer.
 */

import type { MatchMode } from "@/lib/sim/online";
import {
  BASE_RATING,
  resolveDeckChoice,
  type DeckChoice,
  type ResolveDeckOptions,
  type ResolvedDeck,
} from "@/lib/sim/online";

export const DEFAULT_TICKET_TTL_MS = 60_000;
/** Base ranked tolerance in rating points. */
export const RANKED_BASE_WINDOW = 100;
/** Additional tolerance per second the older ticket has waited. */
export const RANKED_WINDOW_GROWTH_PER_SECOND = 25;

export class MatchmakerError extends Error {
  readonly code: "account_required" | "not_allowed";

  constructor(code: "account_required" | "not_allowed", message: string) {
    super(message);
    this.name = "MatchmakerError";
    this.code = code;
  }
}

export interface MatchmakerOptions {
  /** Clock in ms for enqueue timestamps, expiry, windows and `matchedAt` (default `Date.now`). */
  readonly now?: () => number;
  /** How long a waiting ticket stays valid in ms (default 60 s). */
  readonly ticketTtlMs?: number;
  /** Ticket id generator (default monotonic `ticket-N`). */
  readonly newTicketId?: () => string;
  /** Options forwarded to `resolveDeckChoice` (catalog, saved-deck lookup, owner). */
  readonly deckOptions?: ResolveDeckOptions;
}

export interface MatchmakerEnqueueInput {
  /** Stable connection identity; at most one pending ticket per player. */
  readonly playerId: string;
  /** Verified account id (server-side); required for ranked, optional for casual. */
  readonly accountId?: string;
  /** Display name shown to the opponent once matched (default "Player"). */
  readonly name?: string;
  /** Deck choice validated through `resolveDeckChoice` before queueing. */
  readonly deck: DeckChoice;
  /** Matchmaking mode (default casual for old clients). */
  readonly mode?: MatchMode;
  /** Best of 3 (#1487); absent is a single game. */
  readonly bestOf?: 3;
  /** Current season rating for ranked tickets (default base rating). */
  readonly rating?: number;
}

export interface MatchmakerTicket {
  readonly id: string;
  readonly playerId: string;
  readonly accountId?: string;
  readonly mode: MatchMode;
  /** Present only on best-of-3 tickets. */
  readonly bestOf?: 3;
  readonly name: string;
  readonly deck: ResolvedDeck;
  /** Present only on ranked tickets. */
  readonly rating?: number;
  readonly enqueuedAt: number;
  readonly expiresAt: number;
}

export interface MatchmakerMatch {
  /** Oldest waiting ticket (enqueued first). */
  readonly p1: MatchmakerTicket;
  /** Newly enqueued ticket (or the newer member of a ranked pair). */
  readonly p2: MatchmakerTicket;
  readonly mode: MatchMode;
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

/** Current ranked tolerance for a ticket waiting since `enqueuedAt` at `now`. */
export function rankedTolerance(enqueuedAt: number, now: number): number {
  const waitedMs = Math.max(0, now - enqueuedAt);
  return RANKED_BASE_WINDOW + Math.floor(waitedMs / 1000) * RANKED_WINDOW_GROWTH_PER_SECOND;
}

function sameAccount(a: MatchmakerTicket, b: MatchmakerTicket): boolean {
  return a.accountId !== undefined && b.accountId !== undefined && a.accountId === b.accountId;
}

/** Whether two tickets are in the same queue: same mode and same format (#1487). */
export function sameQueue(a: MatchmakerTicket, b: MatchmakerTicket): boolean {
  return a.mode === b.mode && a.bestOf === b.bestOf;
}

function distinctTickets(a: MatchmakerTicket, b: MatchmakerTicket): boolean {
  return a.playerId !== b.playerId && !sameAccount(a, b);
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

  /** 1-based position among active waiting tickets of the same queue, or null if absent/expired. */
  positionFor(playerId: string, now = this.now()): number | null {
    const target = this.queue.find((ticket) => ticket.playerId === playerId);
    if (target === undefined) return null;
    if (target.expiresAt <= now) return null;
    let position = 0;
    for (const ticket of this.queue) {
      if (!sameQueue(ticket, target)) continue;
      if (ticket.expiresAt <= now) continue;
      position += 1;
      if (ticket === target) return position;
    }
    return null;
  }

  /**
   * Validates the deck, queues a ticket for the player (idempotent per
   * `playerId`) and pairs when possible. Ranked requires a server-verified
   * `accountId` (`account_required`); one pending ticket per account is
   * enforced (`not_allowed` for another connection of the same account).
   */
  async enqueue(input: MatchmakerEnqueueInput): Promise<MatchmakerEnqueueResult> {
    const playerId = input.playerId;
    if (playerId.trim() === "") throw new Error("A player id is required");
    const mode: MatchMode = input.mode ?? "casual";
    if (mode !== "casual" && mode !== "ranked") {
      throw new Error(`Unknown match mode ${String(mode)}`);
    }
    if (mode === "ranked" && (input.accountId === undefined || input.accountId.trim() === "")) {
      throw new MatchmakerError("account_required", "Sign in to play Ranked");
    }

    const now = this.now();
    const existing = this.queue.find(
      (ticket) => ticket.playerId === playerId && ticket.expiresAt > now,
    );
    if (existing !== undefined && existing.mode !== mode) {
      throw new MatchmakerError(
        "not_allowed",
        "Leave the current queue before joining another mode",
      );
    }
    if (existing !== undefined && existing.bestOf !== input.bestOf) {
      throw new MatchmakerError(
        "not_allowed",
        "Leave the current queue before changing the format",
      );
    }
    if (input.accountId !== undefined) {
      const other = this.queue.find(
        (ticket) =>
          ticket.accountId === input.accountId &&
          ticket.playerId !== playerId &&
          ticket.expiresAt > now,
      );
      if (other !== undefined) {
        throw new MatchmakerError("not_allowed", "This account is already in the queue");
      }
    }

    const deck = await resolveDeckChoice(input.deck, {
      ...this.deckOptions,
      ...(input.accountId === undefined ? {} : { ownerId: input.accountId }),
    });
    const expired = this.purgeExpired(now);

    const existingNow = this.queue.find((ticket) => ticket.playerId === playerId);
    if (existingNow !== undefined) {
      return { ticket: existingNow, created: false, match: null, expired };
    }

    const trimmedName = input.name?.trim();
    const rating =
      mode === "ranked"
        ? input.rating !== undefined && Number.isFinite(input.rating)
          ? Math.trunc(input.rating)
          : BASE_RATING
        : undefined;
    const ticket: MatchmakerTicket = {
      id: this.newTicketId(),
      playerId,
      ...(input.accountId === undefined ? {} : { accountId: input.accountId }),
      mode,
      ...(input.bestOf === undefined ? {} : { bestOf: input.bestOf }),
      name: trimmedName === undefined || trimmedName === "" ? "Player" : trimmedName,
      deck,
      ...(rating === undefined ? {} : { rating }),
      enqueuedAt: now,
      expiresAt: now + this.ticketTtlMs,
    };
    this.queue.push(ticket);
    const match = this.takeMatch(now);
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

  /**
   * Takes the best currently eligible pair across modes (never the same socket
   * or account), removing both tickets from the queue. Casual is FIFO; ranked
   * picks the smallest rating difference inside the expanding window. Returns
   * null when no pair is eligible right now; `nextPairAt` tells when to retry.
   */
  takeMatch(now = this.now()): MatchmakerMatch | null {
    const active = this.queue.filter((ticket) => ticket.expiresAt > now);
    type Candidate = {
      readonly olderIndex: number;
      readonly newerIndex: number;
      readonly firstEnqueuedAt: number;
      readonly diff: number;
      readonly p1: MatchmakerTicket;
      readonly p2: MatchmakerTicket;
    };
    let best: Candidate | null = null;
    const consider = (candidate: Candidate): void => {
      if (best === null) {
        best = candidate;
        return;
      }
      if (candidate.firstEnqueuedAt !== best.firstEnqueuedAt) {
        if (candidate.firstEnqueuedAt < best.firstEnqueuedAt) best = candidate;
        return;
      }
      if (candidate.diff !== best.diff) {
        if (candidate.diff < best.diff) best = candidate;
        return;
      }
      if (candidate.olderIndex !== best.olderIndex) {
        if (candidate.olderIndex < best.olderIndex) best = candidate;
        return;
      }
      if (candidate.newerIndex < best.newerIndex) best = candidate;
    };

    for (let older = 0; older < active.length; older += 1) {
      const p1 = active[older]!;
      const p1Index = this.queue.indexOf(p1);
      for (let newer = older + 1; newer < active.length; newer += 1) {
        const p2 = active[newer]!;
        if (!sameQueue(p1, p2)) continue;
        if (!distinctTickets(p1, p2)) continue;
        if (p1.mode === "casual") {
          const p2Index = this.queue.indexOf(p2);
          consider({
            olderIndex: p1Index,
            newerIndex: p2Index,
            firstEnqueuedAt: p1.enqueuedAt,
            diff: newer - older,
            p1,
            p2,
          });
          continue;
        }
        const diff = Math.abs((p1.rating ?? BASE_RATING) - (p2.rating ?? BASE_RATING));
        const window = Math.max(
          rankedTolerance(p1.enqueuedAt, now),
          rankedTolerance(p2.enqueuedAt, now),
        );
        if (diff > window) continue;
        const p2Index = this.queue.indexOf(p2);
        consider({
          olderIndex: p1Index,
          newerIndex: p2Index,
          firstEnqueuedAt: Math.min(p1.enqueuedAt, p2.enqueuedAt),
          diff,
          p1,
          p2,
        });
      }
    }
    if (best === null) return null;
    const chosen: Candidate = best;

    // Remove the newer index first so the older index stays valid.
    this.queue.splice(chosen.newerIndex, 1);
    this.queue.splice(chosen.olderIndex, 1);
    return {
      p1: chosen.p1,
      p2: chosen.p2,
      mode: chosen.p1.mode,
      matchedAt: now,
    };
  }

  /**
   * Earliest timestamp at which some waiting ranked pair becomes eligible as
   * its tolerance window expands, or null when no ranked pair can still form.
   * Casual pairs never become eligible with time (they pair on enqueue).
   */
  nextPairAt(now = this.now()): number | null {
    const ranked = this.queue.filter(
      (ticket) => ticket.mode === "ranked" && ticket.expiresAt > now,
    );
    let next: number | null = null;
    for (let i = 0; i < ranked.length; i += 1) {
      const a = ranked[i]!;
      for (let j = i + 1; j < ranked.length; j += 1) {
        const b = ranked[j]!;
        if (!sameQueue(a, b) || !distinctTickets(a, b)) continue;
        const diff = Math.abs((a.rating ?? BASE_RATING) - (b.rating ?? BASE_RATING));
        const olderEnqueuedAt = Math.min(a.enqueuedAt, b.enqueuedAt);
        const neededSeconds =
          diff <= RANKED_BASE_WINDOW
            ? 0
            : Math.ceil((diff - RANKED_BASE_WINDOW) / RANKED_WINDOW_GROWTH_PER_SECOND);
        const eligibleAt = Math.max(now, olderEnqueuedAt + neededSeconds * 1000);
        if (eligibleAt >= a.expiresAt || eligibleAt >= b.expiresAt) continue;
        if (next === null || eligibleAt < next) next = eligibleAt;
      }
    }
    return next;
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
}
