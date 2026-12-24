/**
 * Repositório online (F7 I3, seção 5.3): salas (`online_rooms`) e partidas
 * (`online_matches`) em Drizzle, recebendo o `db` como argumento (não importa
 * `./index` nem `server-only`, então roda em `pnpm test:db`).
 *
 * `appendIntent` é um único UPDATE atômico com `WHERE seq = expectedSeq` e
 * `intents || jsonb_build_array(...)`: duas chamadas concorrentes no mesmo seq
 * nunca duplicam o log. Timestamps são milissegundos no domínio e
 * `timestamptz` no banco. `findRoomByCode`/`deleteExpiredRooms` aplicam o TTL
 * da sala (partidas vão em cascade).
 */
import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { canonicalJson, type Intent } from "@/lib/sim/engine";
import {
  DEFAULT_ROOM_TTL_MS,
  type HistoryProgress,
  type MatchProgress,
  type MatchRecord,
  type NewMatchRecord,
  type NewRoomRecord,
  type RoomRecord,
} from "@/lib/sim/online/store";
import { isOpenSeries } from "@/lib/sim/online/series";
import { onlineMatches, onlineRooms } from "./schema";

/** `NodePgDatabase` com ou sem o schema tipado (o teste usa sem). */
export type OnlineDb = NodePgDatabase<Record<string, unknown>>;

export interface CreateRoomOptions {
  readonly id?: string;
  readonly now?: number;
  readonly roomTtlMs?: number;
}

export interface CreateMatchOptions {
  readonly now?: number;
}

type RoomRow = typeof onlineRooms.$inferSelect;
type MatchRow = typeof onlineMatches.$inferSelect;

/**
 * A best of 3 (#1487) lives in the `seats` jsonb under `series`, so it needs no
 * migration; a single game writes exactly the seats, as before.
 */
type SeatsColumn = RoomRecord["seats"] & { readonly series?: RoomRecord["series"] };

function seatsColumn(room: Pick<RoomRecord, "seats" | "series">): SeatsColumn {
  return room.series === undefined ? room.seats : { ...room.seats, series: room.series };
}

function roomFromRow(row: RoomRow): RoomRecord {
  const { series, ...seats } = row.seats as SeatsColumn;
  return {
    id: row.id,
    code: row.code,
    hostSeat: row.hostSeat === "p2" ? "p2" : "p1",
    seats,
    ...(series === undefined ? {} : { series }),
    ...(row.seatDecks === null || row.seatDecks === undefined ? {} : { seatDecks: row.seatDecks }),
    practice: row.practice === true,
    mode: row.mode === "ranked" ? "ranked" : "casual",
    currentMatchId: row.currentMatchId,
    rematchVotes: row.rematchVotes,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
  };
}

function matchFromRow(row: MatchRow): MatchRecord {
  return {
    id: row.id,
    roomId: row.roomId,
    rematchOf: row.rematchOf,
    config: row.config,
    deckLists: row.deckLists,
    ...(row.cosmetics === null ? {} : { cosmetics: row.cosmetics as MatchRecord["cosmetics"] }),
    ...(row.cardArts === null ? {} : { cardArts: row.cardArts as MatchRecord["cardArts"] }),
    ...(row.deckMeta === null ? {} : { deckMeta: row.deckMeta as MatchRecord["deckMeta"] }),
    defsHash: row.defsHash,
    intents: row.intents,
    undoneIntents: row.undoneIntents ?? [],
    seq: row.seq,
    status: row.status === "finished" ? "finished" : "playing",
    result: row.result,
    finalHash: row.finalHash,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

function uniqueViolation(error: unknown, depth = 0): { readonly constraint: string } | null {
  if (depth > 4 || typeof error !== "object" || error === null) return null;
  const record = error as {
    readonly code?: unknown;
    readonly constraint_name?: unknown;
    readonly constraint?: unknown;
    readonly cause?: unknown;
  };
  if (record.code === "23505") {
    const constraint =
      typeof record.constraint_name === "string"
        ? record.constraint_name
        : typeof record.constraint === "string"
          ? record.constraint
          : "";
    return { constraint };
  }
  return uniqueViolation(record.cause, depth + 1);
}

/** Inserts a new room with a unique code and TTL; a code clash throws "... already exists". */
export async function createRoom(
  db: OnlineDb,
  room: NewRoomRecord,
  options: CreateRoomOptions = {},
): Promise<RoomRecord> {
  const now = options.now ?? Date.now();
  const id = options.id ?? randomUUID();
  const expiresAt = now + (options.roomTtlMs ?? DEFAULT_ROOM_TTL_MS);
  try {
    const [row] = await db
      .insert(onlineRooms)
      .values({
        id,
        code: room.code,
        hostSeat: room.hostSeat,
        seats: seatsColumn(room),
        seatDecks: room.seatDecks ?? null,
        practice: room.practice ?? false,
        mode: room.mode ?? "casual",
        currentMatchId: null,
        rematchVotes: [],
        createdAt: new Date(now),
        updatedAt: new Date(now),
        expiresAt: new Date(expiresAt),
      })
      .returning();
    return roomFromRow(row!);
  } catch (error) {
    const conflict = uniqueViolation(error);
    if (conflict !== null) {
      if (conflict.constraint === "" || conflict.constraint.includes("code")) {
        throw new Error(`Room code ${room.code} already exists`);
      }
      throw new Error(`Room ${id} already exists`);
    }
    throw error;
  }
}

/**
 * Finds a room by its public code. A room past `expiresAt` is deleted (its
 * matches go in cascade) and reported as `null`.
 */
export async function findRoomByCode(
  db: OnlineDb,
  code: string,
  now = Date.now(),
): Promise<RoomRecord | null> {
  const [row] = await db.select().from(onlineRooms).where(eq(onlineRooms.code, code));
  if (row === undefined) return null;
  if (row.expiresAt.getTime() <= now) {
    // An open series waits for the sweep to close it (#1487).
    if (!isOpenSeries(roomFromRow(row).series)) {
      await db.delete(onlineRooms).where(eq(onlineRooms.id, row.id));
    }
    return null;
  }
  return roomFromRow(row);
}

/** Updates a room by id; `null` when the id does not exist. */
export async function updateRoom(db: OnlineDb, room: RoomRecord): Promise<RoomRecord | null> {
  try {
    const [row] = await db
      .update(onlineRooms)
      .set({
        code: room.code,
        hostSeat: room.hostSeat,
        seats: seatsColumn(room),
        seatDecks: room.seatDecks ?? null,
        practice: room.practice,
        mode: room.mode,
        currentMatchId: room.currentMatchId,
        rematchVotes: [...room.rematchVotes],
        updatedAt: new Date(room.updatedAt),
        expiresAt: new Date(room.expiresAt),
      })
      .where(eq(onlineRooms.id, room.id))
      .returning();
    return row === undefined ? null : roomFromRow(row);
  } catch (error) {
    const conflict = uniqueViolation(error);
    if (conflict !== null) throw new Error(`Room code ${room.code} already exists`);
    throw error;
  }
}

/** Inserts a match playing at seq 0 with an empty canonical log. */
export async function createMatch(
  db: OnlineDb,
  match: NewMatchRecord,
  options: CreateMatchOptions = {},
): Promise<MatchRecord> {
  const now = options.now ?? Date.now();
  try {
    const [row] = await db
      .insert(onlineMatches)
      .values({
        id: match.id,
        roomId: match.roomId,
        rematchOf: match.rematchOf,
        config: match.config,
        deckLists: match.deckLists,
        cosmetics: match.cosmetics ?? null,
        cardArts: match.cardArts ?? null,
        deckMeta: match.deckMeta ?? null,
        defsHash: match.defsHash,
        intents: [],
        undoneIntents: [],
        seq: 0,
        status: "playing",
        result: null,
        finalHash: null,
        createdAt: new Date(match.createdAt),
        updatedAt: new Date(now),
      })
      .returning();
    return matchFromRow(row!);
  } catch (error) {
    const conflict = uniqueViolation(error);
    if (conflict !== null) throw new Error(`Match ${match.id} already exists`);
    throw error;
  }
}

/** Reads a match and its canonical log, or `null` when the id does not exist. */
export async function getMatch(db: OnlineDb, id: string): Promise<MatchRecord | null> {
  const [row] = await db.select().from(onlineMatches).where(eq(onlineMatches.id, id));
  return row === undefined ? null : matchFromRow(row);
}

/**
 * Appends one intent and advances seq/status/result/finalHash atomically.
 * The single UPDATE checks `seq = expectedSeq`, so a stale or concurrent
 * writer affects 0 rows and returns `false` without touching the log.
 */
export async function appendIntent(
  db: OnlineDb,
  matchId: string,
  expectedSeq: number,
  intent: Intent,
  progress: MatchProgress & { readonly seq: number },
  now = Date.now(),
): Promise<boolean> {
  const updated = await db
    .update(onlineMatches)
    .set({
      intents: sql`${onlineMatches.intents} || jsonb_build_array(${JSON.stringify(intent)}::jsonb)`,
      undoneIntents: sql`'[]'::jsonb`,
      seq: progress.seq,
      status: progress.status,
      result: progress.result,
      finalHash: progress.finalHash,
      updatedAt: new Date(now),
    })
    .where(and(eq(onlineMatches.id, matchId), eq(onlineMatches.seq, expectedSeq)))
    .returning({ id: onlineMatches.id });
  if (updated.length > 0) return true;
  const [row] = await db.select().from(onlineMatches).where(eq(onlineMatches.id, matchId));
  if (row === undefined) return false;
  const stored = matchFromRow(row);
  if (stored.seq !== progress.seq) return false;
  const last = stored.intents.at(-1);
  return last !== undefined && canonicalJson(last) === canonicalJson(intent);
}

/**
 * Replaces the applied log and the undone future (Undo/Redo) atomically,
 * guarded by `seq = expectedSeq`; a stale/concurrent writer affects 0 rows.
 */
export async function replaceHistory(
  db: OnlineDb,
  matchId: string,
  expectedSeq: number,
  progress: HistoryProgress,
  now = Date.now(),
): Promise<boolean> {
  const updated = await db
    .update(onlineMatches)
    .set({
      intents: [...progress.intents],
      undoneIntents: [...progress.undoneIntents],
      seq: progress.seq,
      status: progress.status,
      result: progress.result,
      finalHash: progress.finalHash,
      updatedAt: new Date(now),
    })
    .where(and(eq(onlineMatches.id, matchId), eq(onlineMatches.seq, expectedSeq)))
    .returning({ id: onlineMatches.id });
  return updated.length > 0;
}

/** Sets only the final state hash (and updated_at); `false` when the match is missing. */
export async function setFinalHash(
  db: OnlineDb,
  matchId: string,
  finalHash: string,
  now = Date.now(),
): Promise<boolean> {
  const updated = await db
    .update(onlineMatches)
    .set({ finalHash, updatedAt: new Date(now) })
    .where(eq(onlineMatches.id, matchId))
    .returning({ id: onlineMatches.id });
  return updated.length > 0;
}

/** Updates only status (and result) of a match; `false` when the match is missing. */
export async function updateMatchStatus(
  db: OnlineDb,
  matchId: string,
  status: MatchRecord["status"],
  result: MatchRecord["result"],
  now = Date.now(),
): Promise<boolean> {
  const updated = await db
    .update(onlineMatches)
    .set({ status, result, updatedAt: new Date(now) })
    .where(eq(onlineMatches.id, matchId))
    .returning({ id: onlineMatches.id });
  return updated.length > 0;
}

/**
 * Rooms whose current match is still playing and which have not expired
 * (#1317): the persona table scheduler rehydrates them after a restart.
 */
export async function listPlayingRooms(db: OnlineDb, now = Date.now()): Promise<RoomRecord[]> {
  const rows = await db
    .select({ room: onlineRooms })
    .from(onlineRooms)
    .innerJoin(onlineMatches, eq(onlineMatches.id, onlineRooms.currentMatchId))
    .where(and(eq(onlineMatches.status, "playing"), gt(onlineRooms.expiresAt, new Date(now))))
    .orderBy(asc(onlineRooms.createdAt), asc(onlineRooms.id));
  return rows.map((row) => roomFromRow(row.room));
}

/** Deletes rooms past `expiresAt` (matches in cascade) and returns how many went. */
/** Expired rooms whose best of 3 is still open (#1487). */
export async function listExpiredSeriesRooms(
  db: OnlineDb,
  now = Date.now(),
): Promise<RoomRecord[]> {
  const rows = await db
    .select()
    .from(onlineRooms)
    .where(
      and(
        lte(onlineRooms.expiresAt, new Date(now)),
        sql`${onlineRooms.seats} -> 'series' -> 'state' ->> 'id' is not null`,
        sql`${onlineRooms.seats} -> 'series' -> 'state' ->> 'winner' is null`,
      ),
    );
  return rows.map(roomFromRow);
}

export async function deleteExpiredRooms(db: OnlineDb, now = Date.now()): Promise<number> {
  const deleted = await db
    .delete(onlineRooms)
    .where(lte(onlineRooms.expiresAt, new Date(now)))
    .returning({ id: onlineRooms.id });
  return deleted.length;
}
