/**
 * Port de persistência do online (F7 D5, seção 5.3 de docs/online-architecture.md)
 * e o `MemoryOnlineStore` local (fallback sem banco).
 *
 * O store só avança o log de intents quando o `seq` persistido é o
 * `expectedSeq` (guarda atômica); a implementação Postgres chega na I3.
 */

import type { DeckList } from "@/lib/sim/cards/deck-list";
import type { GameConfigInput, GameEndReason, Intent, Seat } from "@/lib/sim/engine";

export const DEFAULT_ROOM_TTL_MS = 24 * 60 * 60 * 1000;

/** Short TTL after a match finishes: enough to vote rematch or resume by token. */
export const DEFAULT_FINISHED_ROOM_TTL_MS = 30_000;

/** Short TTL for a room abandoned by `leave` (token resume still works inside it). */
export const DEFAULT_ABANDONED_ROOM_TTL_MS = 30_000;

/** How often the manager sweeps expired rooms (short TTLs need a tighter loop). */
export const DEFAULT_SWEEP_INTERVAL_MS = 10_000;

export interface RoomRecord {
  readonly id: string;
  readonly code: string;
  readonly hostSeat: Seat;
  readonly seats: Partial<Record<Seat, { readonly name: string; readonly tokenHash: string }>>;
  /** Practice room: both seats may Undo/Redo moves from the shared history. */
  readonly practice: boolean;
  readonly currentMatchId: string | null;
  readonly rematchVotes: readonly Seat[];
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly expiresAt: number;
}

export interface MatchRecord {
  readonly id: string;
  readonly roomId: string;
  readonly rematchOf: string | null;
  readonly config: GameConfigInput;
  readonly deckLists: Readonly<Record<Seat, DeckList>>;
  readonly defsHash: string;
  readonly intents: readonly Intent[];
  /** Undone future intents still available for Redo (practice rooms). */
  readonly undoneIntents: readonly Intent[];
  readonly seq: number;
  readonly status: "playing" | "finished";
  readonly result: { readonly winner: Seat; readonly reason: GameEndReason } | null;
  readonly finalHash: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface MatchProgress {
  readonly status: "playing" | "finished";
  readonly result: { readonly winner: Seat; readonly reason: GameEndReason } | null;
  readonly finalHash: string | null;
}

export type NewMatchRecord = Omit<
  MatchRecord,
  "seq" | "intents" | "undoneIntents" | "status" | "result" | "finalHash" | "updatedAt"
>;

export type NewRoomRecord = Omit<
  RoomRecord,
  "id" | "practice" | "currentMatchId" | "rematchVotes" | "createdAt" | "updatedAt" | "expiresAt"
> & { readonly practice?: boolean };

/** Progress of a history move (Undo/Redo): replaces the applied log and redo stack. */
export interface HistoryProgress extends MatchProgress {
  readonly seq: number;
  readonly intents: readonly Intent[];
  readonly undoneIntents: readonly Intent[];
}

export interface OnlineStore {
  createRoom(room: NewRoomRecord): Promise<RoomRecord>;
  findRoomByCode(code: string): Promise<RoomRecord | null>;
  updateRoom(room: RoomRecord): Promise<void>;
  createMatch(match: NewMatchRecord): Promise<MatchRecord>;
  getMatch(id: string): Promise<MatchRecord | null>;
  /** Advance the log atomically; false if the persisted seq is not `expectedSeq`. */
  appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean>;
  /** Replace the applied log and redo stack (Undo/Redo), guarded by `seq`. */
  replaceHistory(matchId: string, expectedSeq: number, progress: HistoryProgress): Promise<boolean>;
  /** Deletes expired rooms (their matches in cascade); returns how many rooms went. */
  sweep?(now: number): Promise<number>;
  /** Liveness probe for `/readyz` (Postgres runs `select 1`); absent means memory store. */
  ping?(): Promise<void>;
  close?(): Promise<void>;
}

export interface MemoryOnlineStoreOptions {
  /** Clock for timestamps/TTL (default `Date.now`). */
  readonly now?: () => number;
  /** Id generator for new rooms/matches (default `crypto.randomUUID`). */
  readonly newId?: () => string;
  /** Room TTL in milliseconds (default 24 h). */
  readonly roomTtlMs?: number;
}

function defaultNewId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  fallbackId += 1;
  return `id-${fallbackId.toString(36)}`;
}

let fallbackId = 0;

/**
 * In-memory `OnlineStore`: the local/test fallback and the reference for the
 * seq guard. All mutations happen synchronously inside each async method, so
 * a `seq` is checked and advanced atomically in the event loop.
 */
export class MemoryOnlineStore implements OnlineStore {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly roomsByCode = new Map<string, string>();
  private readonly matches = new Map<string, MatchRecord>();
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly roomTtlMs: number;

  constructor(options: MemoryOnlineStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.newId = options.newId ?? defaultNewId;
    this.roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  }

  async createRoom(room: NewRoomRecord): Promise<RoomRecord> {
    if (this.roomsByCode.has(room.code)) {
      throw new Error(`Room code ${room.code} already exists`);
    }
    const now = this.now();
    const record: RoomRecord = {
      ...room,
      id: this.newId(),
      practice: room.practice ?? false,
      currentMatchId: null,
      rematchVotes: [],
      createdAt: now,
      updatedAt: now,
      expiresAt: now + this.roomTtlMs,
    };
    this.rooms.set(record.id, record);
    this.roomsByCode.set(record.code, record.id);
    return record;
  }

  async findRoomByCode(code: string): Promise<RoomRecord | null> {
    const id = this.roomsByCode.get(code);
    if (id === undefined) return null;
    const room = this.rooms.get(id);
    if (room === undefined) {
      this.roomsByCode.delete(code);
      return null;
    }
    if (room.expiresAt <= this.now()) {
      this.deleteRoom(room);
      return null;
    }
    return room;
  }

  async updateRoom(room: RoomRecord): Promise<void> {
    const previous = this.rooms.get(room.id);
    if (previous === undefined) throw new Error(`Room ${room.id} not found`);
    if (previous.code !== room.code) {
      if (this.roomsByCode.has(room.code)) {
        throw new Error(`Room code ${room.code} already exists`);
      }
      this.roomsByCode.delete(previous.code);
      this.roomsByCode.set(room.code, room.id);
    }
    this.rooms.set(room.id, { ...room, updatedAt: this.now() });
  }

  async createMatch(match: NewMatchRecord): Promise<MatchRecord> {
    if (this.matches.has(match.id)) {
      throw new Error(`Match ${match.id} already exists`);
    }
    const record: MatchRecord = {
      ...match,
      seq: 0,
      intents: [],
      undoneIntents: [],
      status: "playing",
      result: null,
      finalHash: null,
      updatedAt: this.now(),
    };
    this.matches.set(record.id, record);
    return record;
  }

  async getMatch(id: string): Promise<MatchRecord | null> {
    return this.matches.get(id) ?? null;
  }

  async appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean> {
    const match = this.matches.get(matchId);
    if (match === undefined || match.seq !== expectedSeq) return false;
    this.matches.set(matchId, {
      ...match,
      intents: [...match.intents, intent],
      undoneIntents: [],
      seq: progress.seq,
      status: progress.status,
      result: progress.result,
      finalHash: progress.finalHash,
      updatedAt: this.now(),
    });
    return true;
  }

  async replaceHistory(
    matchId: string,
    expectedSeq: number,
    progress: HistoryProgress,
  ): Promise<boolean> {
    const match = this.matches.get(matchId);
    if (match === undefined || match.seq !== expectedSeq) return false;
    this.matches.set(matchId, {
      ...match,
      intents: [...progress.intents],
      undoneIntents: [...progress.undoneIntents],
      seq: progress.seq,
      status: progress.status,
      result: progress.result,
      finalHash: progress.finalHash,
      updatedAt: this.now(),
    });
    return true;
  }

  async sweep(now: number): Promise<number> {
    let removed = 0;
    for (const room of [...this.rooms.values()]) {
      if (room.expiresAt <= now) {
        this.deleteRoom(room);
        removed += 1;
      }
    }
    return removed;
  }

  async close(): Promise<void> {
    this.rooms.clear();
    this.roomsByCode.clear();
    this.matches.clear();
  }

  private deleteRoom(room: RoomRecord): void {
    this.rooms.delete(room.id);
    this.roomsByCode.delete(room.code);
    for (const match of [...this.matches.values()]) {
      if (match.roomId === room.id) this.matches.delete(match.id);
    }
  }
}
