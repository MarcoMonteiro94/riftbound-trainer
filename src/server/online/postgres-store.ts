/**
 * `OnlineStore` persistido em Postgres (F7 I3, seção 5.3) e seleção do store
 * por ambiente (`DATABASE_URL` / `ONLINE_STORE`). O repositório em
 * `src/lib/db/online.ts` faz o SQL; aqui ficam relógio/id/TTL injetáveis,
 * mapeamento de erros e `close` idempotente.
 */

import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { createPgPool } from "@/lib/db/pool";
import { getDeck } from "@/lib/db/decks";
import {
  getMatchHistory as getMatchHistoryRow,
  getMatchHistoryDetails as getMatchHistoryDetailsRow,
  getMatchHistorySummary as getMatchHistorySummaryRow,
  listMatchHistory as listMatchHistoryRows,
  recordMatchHistory as recordMatchHistoryRow,
  recordMatchHistoryDetails as recordMatchHistoryDetailsRow,
} from "@/lib/db/history";
import {
  getRankedMatch as getRankedMatchRow,
  getRankedProfile as getRankedProfileRow,
  listRankedLeaderboard as listRankedLeaderboardRows,
  listRankedMatches as listRankedMatchesRows,
  recordRankedMatch as recordRankedMatchRow,
} from "@/lib/db/ranked";
import {
  recordMatchReplay as recordMatchReplayRow,
  recordReplaySteps as recordReplayStepsRow,
} from "@/lib/db/match-replays";
import { isMissingPersonaSchemaError } from "@/lib/db/schema-compat";
import { recordSeriesGame as recordSeriesGameRow } from "@/lib/db/series";
import {
  appendPersonaVersion as appendPersonaVersionRow,
  latestPersonaDecks as latestPersonaDeckRows,
  legendResults as legendResultRows,
  listPersonaVersions as listPersonaVersionRows,
  personaRecentMatches as personaRecentMatchRows,
} from "@/lib/db/persona-versions";
import { listPersonaNicks as listPersonaNickRows } from "@/lib/db/persona-nicks";
import {
  appendIntent,
  createMatch,
  createRoom,
  deleteExpiredRooms,
  findRoomByCode,
  getMatch,
  listPlayingRooms as listPlayingRoomsRows,
  listExpiredSeriesRooms as listExpiredSeriesRoomsRows,
  replaceHistory,
  setFinalHash,
  updateMatchStatus,
  updateRoom,
  type OnlineDb,
} from "@/lib/db/online";
import type { DeckList } from "@/lib/sim/cards/deck-list";
import type { Intent } from "@/lib/sim/engine";
import type { FrozenReplay } from "@/lib/sim/replay/frozen";
import type { MatchReplay } from "@/lib/sim/replay/format";
import {
  DEFAULT_ROOM_TTL_MS,
  MemoryOnlineStore,
  type HistoryProgress,
  type LegendResult,
  type MatchHistoryDetailsInput,
  type MatchHistoryDetailsRecord,
  type MatchHistoryFilter,
  type MatchHistoryInput,
  type MatchHistoryRecord,
  type MatchHistorySummary,
  type MatchProgress,
  type MatchRecord,
  type NewMatchRecord,
  type NewRoomRecord,
  type OnlineStore,
  type PersonaMatchSample,
  type PersonaVersionRecord,
  type RankedMatchFilter,
  type RankedMatchInput,
  type SeriesGameLink,
  type RankedMatchRecord,
  type RankedMatchResult,
  type RankedProfile,
  type RoomRecord,
} from "@/lib/sim/online";

/** Storage failure with a stable operation name and no driver detail in the message. */
export class OnlineStoreError extends Error {
  readonly operation: string;

  constructor(operation: string, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "OnlineStoreError";
    this.operation = operation;
  }
}

export interface PostgresOnlineStoreOptions {
  readonly db: OnlineDb;
  /** Closes the underlying client on `close()` (idempotent). */
  readonly close?: () => Promise<void>;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly roomTtlMs?: number;
}

export class PostgresOnlineStore implements OnlineStore {
  private readonly db: OnlineDb;
  private readonly closeClient: (() => Promise<void>) | undefined;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly roomTtlMs: number;
  private closed = false;

  constructor(options: PostgresOnlineStoreOptions) {
    this.db = options.db;
    this.closeClient = options.close;
    this.now = options.now ?? (() => Date.now());
    this.newId = options.newId ?? (() => randomUUID());
    this.roomTtlMs = options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS;
  }

  private async run<T>(operation: string, task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (error) {
      if (error instanceof OnlineStoreError) throw error;
      // Repository-level contract errors are already safe and meaningful.
      if (error instanceof Error && /already exists|not found/.test(error.message)) {
        throw error;
      }
      throw new OnlineStoreError(operation, `Online store ${operation} failed`, error);
    }
  }

  createRoom(room: NewRoomRecord): Promise<RoomRecord> {
    return this.run("createRoom", () =>
      createRoom(this.db, room, {
        id: this.newId(),
        now: this.now(),
        roomTtlMs: this.roomTtlMs,
      }),
    );
  }

  findRoomByCode(code: string): Promise<RoomRecord | null> {
    return this.run("findRoomByCode", () => findRoomByCode(this.db, code, this.now()));
  }

  async updateRoom(room: RoomRecord): Promise<void> {
    await this.run("updateRoom", async () => {
      const updated = await updateRoom(this.db, { ...room, updatedAt: this.now() });
      if (updated === null) throw new Error(`Room ${room.id} not found`);
      return updated;
    });
  }

  createMatch(match: NewMatchRecord): Promise<MatchRecord> {
    return this.run("createMatch", () => createMatch(this.db, match, { now: this.now() }));
  }

  getMatch(id: string): Promise<MatchRecord | null> {
    return this.run("getMatch", () => getMatch(this.db, id));
  }

  appendIntent(
    matchId: string,
    expectedSeq: number,
    intent: Intent,
    progress: MatchProgress & { readonly seq: number },
  ): Promise<boolean> {
    return this.run("appendIntent", () =>
      appendIntent(this.db, matchId, expectedSeq, intent, progress, this.now()),
    );
  }

  replaceHistory(
    matchId: string,
    expectedSeq: number,
    progress: HistoryProgress,
  ): Promise<boolean> {
    return this.run("replaceHistory", () =>
      replaceHistory(this.db, matchId, expectedSeq, progress, this.now()),
    );
  }

  setFinalHash(matchId: string, finalHash: string): Promise<boolean> {
    return this.run("setFinalHash", () => setFinalHash(this.db, matchId, finalHash, this.now()));
  }

  updateMatchStatus(
    matchId: string,
    status: MatchRecord["status"],
    result: MatchRecord["result"],
  ): Promise<boolean> {
    return this.run("updateMatchStatus", () =>
      updateMatchStatus(this.db, matchId, status, result, this.now()),
    );
  }

  getRankedProfile(accountId: string, season: string): Promise<RankedProfile | null> {
    return this.run("getRankedProfile", () => getRankedProfileRow(this.db, accountId, season));
  }

  recordRankedMatch(input: RankedMatchInput): Promise<RankedMatchResult> {
    return this.run("recordRankedMatch", () => recordRankedMatchRow(this.db, input));
  }

  getRankedMatch(matchId: string): Promise<RankedMatchRecord | null> {
    return this.run("getRankedMatch", () => getRankedMatchRow(this.db, matchId));
  }

  listRankedLeaderboard(season: string, limit?: number): Promise<RankedProfile[]> {
    return this.run("listRankedLeaderboard", () =>
      listRankedLeaderboardRows(this.db, season, limit),
    );
  }

  listRankedMatches(filter?: RankedMatchFilter): Promise<RankedMatchRecord[]> {
    return this.run("listRankedMatches", () => listRankedMatchesRows(this.db, filter));
  }

  recordMatchHistory(input: MatchHistoryInput): Promise<MatchHistoryRecord> {
    return this.run("recordMatchHistory", () => recordMatchHistoryRow(this.db, input));
  }

  recordMatchHistoryDetails(input: MatchHistoryDetailsInput): Promise<MatchHistoryDetailsRecord> {
    return this.run("recordMatchHistoryDetails", () =>
      recordMatchHistoryDetailsRow(this.db, input),
    );
  }

  getMatchHistoryDetails(matchId: string): Promise<MatchHistoryDetailsRecord | null> {
    return this.run("getMatchHistoryDetails", () => getMatchHistoryDetailsRow(this.db, matchId));
  }

  listMatchHistory(filter?: MatchHistoryFilter): Promise<MatchHistoryRecord[]> {
    return this.run("listMatchHistory", () => listMatchHistoryRows(this.db, filter));
  }

  recordReplaySteps(matchId: string, frozen: FrozenReplay): Promise<boolean> {
    return this.run("recordReplaySteps", () => recordReplayStepsRow(this.db, matchId, frozen));
  }

  recordMatchReplay(matchId: string, replay: MatchReplay): Promise<boolean> {
    return this.run("recordMatchReplay", () => recordMatchReplayRow(this.db, matchId, replay));
  }

  recordSeriesGame(link: SeriesGameLink): Promise<boolean> {
    return this.run("recordSeriesGame", () => recordSeriesGameRow(this.db, link));
  }

  getMatchHistory(matchId: string): Promise<MatchHistoryRecord | null> {
    return this.run("getMatchHistory", () => getMatchHistoryRow(this.db, matchId));
  }

  getMatchHistorySummary(filter?: MatchHistoryFilter): Promise<MatchHistorySummary> {
    return this.run("getMatchHistorySummary", () => getMatchHistorySummaryRow(this.db, filter));
  }

  listPlayingRooms(): Promise<RoomRecord[]> {
    return this.run("listPlayingRooms", () => listPlayingRoomsRows(this.db, this.now()));
  }

  personaSchemaReady(): Promise<boolean> {
    return this.run("personaSchemaReady", async () => {
      try {
        await this.db.execute(sql`select 1 from personas limit 1`);
        return true;
      } catch (error) {
        if (isMissingPersonaSchemaError(error)) return false;
        throw error;
      }
    });
  }

  listPersonaNicks(): Promise<Readonly<Record<string, string>> | null> {
    return this.run("listPersonaNicks", () => listPersonaNickRows(this.db));
  }

  listPersonaVersions(personaId: string): Promise<PersonaVersionRecord[] | null> {
    return this.run("listPersonaVersions", () => listPersonaVersionRows(this.db, personaId));
  }

  appendPersonaVersion(record: PersonaVersionRecord): Promise<boolean> {
    return this.run("appendPersonaVersion", () => appendPersonaVersionRow(this.db, record));
  }

  personaRecentMatches(personaId: string, limit: number): Promise<PersonaMatchSample[]> {
    return this.run("personaRecentMatches", () =>
      personaRecentMatchRows(this.db, personaId, limit),
    );
  }

  latestPersonaDecks(): Promise<Record<string, string> | null> {
    return this.run("latestPersonaDecks", () => latestPersonaDeckRows(this.db));
  }

  legendResults(season: string, since?: number): Promise<LegendResult[]> {
    return this.run("legendResults", () => legendResultRows(this.db, season, since));
  }

  listExpiredSeriesRooms(now: number): Promise<RoomRecord[]> {
    return this.run("listExpiredSeriesRooms", () => listExpiredSeriesRoomsRows(this.db, now));
  }

  sweep(now = this.now()): Promise<number> {
    return this.run("sweep", () => deleteExpiredRooms(this.db, now));
  }

  ping(): Promise<void> {
    return this.run("ping", async () => {
      await this.db.execute(sql`select 1`);
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.closeClient === undefined) return;
    try {
      await this.closeClient();
    } catch (error) {
      throw new OnlineStoreError("close", "Online store close failed", error);
    }
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SavedDeckLookup {
  getSavedDeck(
    id: string,
    ownerId?: string,
  ): Promise<{ readonly name: string; readonly list: DeckList } | null>;
  close(): Promise<void>;
}

/**
 * Saved-deck lookup for the online lobby (F7 I5): reads `decks` by UUID and
 * returns only the name and `DeckList`. A malformed id is a clean miss, never
 * a Postgres uuid error. The caller closes the pool on shutdown.
 */
export function createPostgresSavedDeckLookup(url: string): SavedDeckLookup {
  const pool = createPgPool(url, { purpose: "online" });
  const db: NodePgDatabase<Record<string, unknown>> = drizzle(pool);
  return {
    async getSavedDeck(id, ownerId) {
      if (!UUID_PATTERN.test(id)) return null;
      const deck = await getDeck(db, id, ownerId ?? null);
      return deck === null
        ? null
        : { name: deck.name, list: deck.list, cardArts: deck.cardArts ?? {} };
    },
    async close() {
      await pool.end();
    },
  };
}

/** Creates a Postgres-backed store and Drizzle client from a connection URL. */
export function createPostgresOnlineStore(
  url: string,
  options: Omit<PostgresOnlineStoreOptions, "db" | "close"> = {},
): PostgresOnlineStore {
  const pool = createPgPool(url, { purpose: "online" });
  const db: NodePgDatabase<Record<string, unknown>> = drizzle(pool);
  return new PostgresOnlineStore({
    ...options,
    db,
    close: async () => {
      await pool.end();
    },
  });
}

export type OnlineStoreKind = "postgres" | "memory";

export interface OnlineStoreSelection {
  readonly kind: OnlineStoreKind;
  readonly store: OnlineStore;
  readonly reason: string;
}

export interface SelectOnlineStoreOptions {
  readonly createPostgres?: (url: string) => OnlineStore;
  readonly createMemory?: () => OnlineStore;
}

/**
 * Picks the store from the environment: Postgres when `DATABASE_URL` exists
 * and `ONLINE_STORE !== "memory"`; otherwise the in-memory fallback with an
 * explicit reason that `main.ts` logs.
 */
export function selectOnlineStore(
  env: Readonly<Record<string, string | undefined>> = process.env,
  options: SelectOnlineStoreOptions = {},
): OnlineStoreSelection {
  const createMemory = options.createMemory ?? (() => new MemoryOnlineStore());
  const createPostgres =
    options.createPostgres ?? ((url: string) => createPostgresOnlineStore(url));
  const raw = env.ONLINE_STORE?.trim().toLowerCase();
  const url = env.DATABASE_URL?.trim();

  if (raw === "memory") {
    return { kind: "memory", store: createMemory(), reason: "ONLINE_STORE=memory" };
  }
  if (raw !== undefined && raw !== "" && raw !== "postgres") {
    return {
      kind: "memory",
      store: createMemory(),
      reason: `ONLINE_STORE=${raw} is not supported; using the in-memory store`,
    };
  }
  if (url === undefined || url === "") {
    return {
      kind: "memory",
      store: createMemory(),
      reason:
        raw === "postgres"
          ? "ONLINE_STORE=postgres but DATABASE_URL is not set; using the in-memory store"
          : "DATABASE_URL is not set; using the in-memory store",
    };
  }
  return {
    kind: "postgres",
    store: createPostgres(url),
    reason: raw === "postgres" ? "ONLINE_STORE=postgres" : "DATABASE_URL is set",
  };
}
