import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDeck, deleteDeck, updateDeck } from "@/lib/db/decks";
import {
  getMatchHistory,
  getMatchHistorySummary,
  listMatchHistory,
  recordMatchHistory,
} from "@/lib/db/history";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { createMatch, createRoom, getMatch } from "@/lib/db/online";
import { matchHistory } from "@/lib/db/schema";
import { STARTER_DECKS, type DeckList } from "@/lib/sim/cards";
import type { GameConfigInput } from "@/lib/sim/engine";
import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type DeckChoice,
  type MatchHistoryInput,
  type MatchSnapshot,
  type ServerMessage,
} from "@/lib/sim/online";
import { duelConfig } from "@/lib/sim/client/fixtures/decks";
import { PostgresOnlineStore } from "@/server/online/postgres-store";
import { RoomManager, type RoomConnection } from "@/server/online/rooms";
import { seedStatsData } from "@tests/support/stats-seed";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_stats_test_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

async function asRole<T>(
  role: "authenticated" | "anon" | "service_role",
  userId: string | null,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    if (userId !== null) {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId })}, true)`;
    }
    return fn(tx);
  }) as Promise<T>;
}

const starter = STARTER_DECKS[0]!;
const otherStarter = STARTER_DECKS[1]!;
const legalList: DeckList = {
  legend: starter.legend,
  champion: starter.champion,
  mainDeck: starter.mainDeck.map(({ name, count }) => ({ name, count })),
  runes: starter.runes.map(({ name, count }) => ({ name, count })),
  battlefields: [...starter.battlefields],
};

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const DEC_15 = Date.UTC(2026, 11, 15, 12, 0, 0);
const JAN_01 = Date.UTC(2027, 0, 1, 0, 0, 0);

function historyInput(overrides: Partial<MatchHistoryInput> = {}): MatchHistoryInput {
  const matchId = overrides.matchId ?? randomUUID();
  return {
    matchId,
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: "2026-12",
    startedAt: DEC_15,
    finishedAt: DEC_15 + 60_000,
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: B,
    winnerAccountId: A,
    p1Deck: {
      source: "starter",
      deckId: null,
      name: starter.name,
      legend: starter.legend,
      champion: starter.champion,
    },
    p2Deck: {
      source: "custom",
      deckId: null,
      name: "Bob custom",
      legend: otherStarter.legend,
      champion: otherStarter.champion,
    },
    createdAt: DEC_15 + 60_000,
    ...overrides,
  };
}

function rawRow(overrides: Partial<typeof matchHistory.$inferInsert> = {}) {
  return {
    matchId: randomUUID(),
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: "2026-12",
    startedAt: new Date(DEC_15),
    finishedAt: new Date(DEC_15 + 1_000),
    durationMs: 1_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: B,
    winnerAccountId: A,
    p1DeckSource: "starter",
    p1DeckId: null,
    p1DeckName: "Annie",
    p1Legend: "Annie",
    p1Champion: "Annie",
    p2DeckSource: "custom",
    p2DeckId: null,
    p2DeckName: "Bob custom",
    p2Legend: "Garen",
    p2Champion: "Garen",
    ...overrides,
  };
}

describe("match_history schema, constraints and RLS (#1046)", () => {
  it("creates the table with five indexes, RLS enabled, no policies and role grants", async () => {
    const tables = await sql<{ table_name: string }[]>`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name = 'match_history'`;
    expect(tables.map((row) => row.table_name)).toEqual(["match_history"]);

    const indexes = await sql<{ indexname: string }[]>`
      select indexname from pg_indexes
      where schemaname = 'public' and tablename = 'match_history'
        and indexname = any(${[
          "match_history_p1_finished_idx",
          "match_history_p2_finished_idx",
          "match_history_finished_idx",
          "match_history_mode_finished_idx",
          "match_history_season_mode_idx",
        ]})
      order by indexname`;
    expect(indexes.map((row) => row.indexname)).toEqual([
      "match_history_finished_idx",
      "match_history_mode_finished_idx",
      "match_history_p1_finished_idx",
      "match_history_p2_finished_idx",
      "match_history_season_mode_idx",
    ]);

    const rls = await sql<{ relrowsecurity: boolean }[]>`
      select c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = 'match_history'`;
    expect(rls).toEqual([{ relrowsecurity: true }]);
    const policies = await sql`
      select policyname from pg_policies
      where schemaname = 'public' and tablename = 'match_history'`;
    expect(policies).toEqual([]);

    await expect(
      asRole("anon", null, (tx) => tx`select count(*) from match_history`),
    ).rejects.toThrow();
    await expect(
      asRole("authenticated", A, (tx) => tx`select count(*) from match_history`),
    ).rejects.toThrow();
    await expect(
      asRole(
        "authenticated",
        A,
        (tx) => tx`insert into match_history (match_id) values (${randomUUID()})`,
      ),
    ).rejects.toThrow();
    await expect(
      asRole(
        "anon",
        null,
        (tx) => tx`insert into match_history (match_id) values (${randomUUID()})`,
      ),
    ).rejects.toThrow();
    const asService = await asRole(
      "service_role",
      null,
      (tx) => tx`select count(*)::int as count from match_history`,
    );
    expect(asService).toEqual([{ count: expect.any(Number) }]);
    // The application owner role (postgres) keeps full access.
    const owned = await sql`select count(*)::int as count from match_history`;
    expect(owned[0]!.count).toEqual(expect.any(Number));

    const deckMetaColumn = await sql`
      select column_name, data_type from information_schema.columns
      where table_schema = 'public' and table_name = 'online_matches' and column_name = 'deck_meta'`;
    expect(deckMetaColumn).toEqual([{ column_name: "deck_meta", data_type: "jsonb" }]);
  });

  it("rejects invalid season, mode, accounts, winner, decks and duration", async () => {
    const insertRaw = (overrides: Partial<typeof matchHistory.$inferInsert> = {}) =>
      db.insert(matchHistory).values(rawRow(overrides));
    await expect(insertRaw({ season: "2026-13" })).rejects.toThrow();
    await expect(insertRaw({ season: "0000-01" })).rejects.toThrow();
    await expect(insertRaw({ season: "2026-1" })).rejects.toThrow();
    await expect(insertRaw({ mode: "practice" })).rejects.toThrow();
    await expect(insertRaw({ durationMs: -1 })).rejects.toThrow();
    await expect(insertRaw({ endReason: "forfeit" })).rejects.toThrow();
    await expect(insertRaw({ winnerSeat: "p3" })).rejects.toThrow();
    await expect(insertRaw({ p2AccountId: A })).rejects.toThrow();
    await expect(insertRaw({ winnerAccountId: B })).rejects.toThrow();
    await expect(insertRaw({ winnerSeat: "p2", winnerAccountId: A })).rejects.toThrow();
    await expect(insertRaw({ p1DeckSource: "imported" })).rejects.toThrow();
    await expect(insertRaw({ p1DeckName: "   " })).rejects.toThrow();
    await expect(insertRaw({ p2Legend: "" })).rejects.toThrow();

    // The table is decoupled: unknown room/rematch/deck ids need no rows anywhere.
    const orphan = rawRow({
      matchId: randomUUID(),
      roomId: randomUUID(),
      rematchOf: randomUUID(),
      p1DeckId: randomUUID(),
    });
    await expect(db.insert(matchHistory).values(orphan)).resolves.toBeDefined();
  });

  it("records idempotently, including concurrent duplicates, and lists/gets/summarizes", async () => {
    const matchId = randomUUID();
    const input = historyInput({ matchId });
    const first = await recordMatchHistory(db, input);
    const repeat = await recordMatchHistory(db, {
      ...input,
      winnerSeat: "p2",
      winnerAccountId: B,
      durationMs: 1,
    });
    expect(repeat).toEqual(first);
    expect(first).toMatchObject({
      matchId,
      mode: "casual",
      season: "2026-12",
      startedAt: DEC_15,
      finishedAt: DEC_15 + 60_000,
      durationMs: 60_000,
      p1AccountId: A,
      p2AccountId: B,
      winnerAccountId: A,
      createdAt: DEC_15 + 60_000,
    });
    expect(await getMatchHistory(db, matchId)).toEqual(first);
    expect(await getMatchHistory(db, randomUUID())).toBeNull();

    // Concurrent duplicate inserts converge to the single stored row.
    const concurrentId = randomUUID();
    const concurrentInput = historyInput({ matchId: concurrentId, finishedAt: DEC_15 + 70_000 });
    const secondPool = new Pool({ connectionString: withDatabase(url!, dbName), max: 1 });
    const secondDb = drizzle(secondPool);
    try {
      const [left, right] = await Promise.all([
        recordMatchHistory(db, concurrentInput),
        recordMatchHistory(secondDb, concurrentInput),
      ]);
      expect(left).toEqual(right);
      expect(await getMatchHistory(db, concurrentId)).toEqual(left);
    } finally {
      await secondPool.end();
    }

    // Ordering/filtering/summary in an isolated season.
    const rows = [
      historyInput({
        matchId: "00000000-0000-4000-8000-000000000001",
        season: "2031-05",
        mode: "casual",
        finishedAt: DEC_15 + 1_000,
        startedAt: DEC_15,
        durationMs: 1_000,
        winnerSeat: "p1",
        winnerAccountId: C,
        p1AccountId: C,
        p2AccountId: D,
      }),
      historyInput({
        matchId: "00000000-0000-4000-8000-000000000002",
        season: "2031-05",
        mode: "ranked",
        finishedAt: DEC_15 + 2_000,
        startedAt: DEC_15,
        durationMs: 2_000,
        winnerSeat: "p2",
        winnerAccountId: D,
        p1AccountId: C,
        p2AccountId: D,
      }),
      historyInput({
        matchId: "00000000-0000-4000-8000-000000000003",
        season: "2031-05",
        mode: "casual",
        finishedAt: DEC_15 + 2_000,
        startedAt: DEC_15,
        durationMs: 2_000,
        winnerSeat: "p1",
        winnerAccountId: C,
        p1AccountId: C,
        p2AccountId: D,
      }),
      historyInput({
        matchId: "00000000-0000-4000-8000-000000000004",
        season: "2031-06",
        mode: "ranked",
        finishedAt: DEC_15 + 3_000,
        startedAt: DEC_15,
        durationMs: 3_000,
        winnerSeat: "p2",
        winnerAccountId: D,
        p1AccountId: C,
        p2AccountId: D,
      }),
    ];
    for (const row of rows) await recordMatchHistory(db, row);

    const seasonRows = await listMatchHistory(db, { season: "2031-05" });
    expect(seasonRows.map((row) => row.matchId)).toEqual([
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000001",
    ]);
    expect(
      (await listMatchHistory(db, { season: "2031-05", mode: "ranked" })).map((row) => row.matchId),
    ).toEqual(["00000000-0000-4000-8000-000000000002"]);
    expect(
      (await listMatchHistory(db, { season: "2031-05", accountId: D, limit: 2 })).map(
        (row) => row.matchId,
      ),
    ).toEqual(["00000000-0000-4000-8000-000000000003", "00000000-0000-4000-8000-000000000002"]);
    expect(await getMatchHistorySummary(db, { season: "2031-05" })).toEqual({
      games: 3,
      byMode: { casual: 2, ranked: 1 },
    });
    expect(await getMatchHistorySummary(db, { season: "2031-05", accountId: C })).toEqual({
      games: 3,
      byMode: { casual: 2, ranked: 1 },
      account: {
        accountId: C,
        games: 3,
        wins: 2,
        losses: 1,
        byMode: {
          casual: { games: 2, wins: 2, losses: 0 },
          ranked: { games: 1, wins: 0, losses: 1 },
        },
      },
    });
    expect(
      await getMatchHistorySummary(db, { season: "2031-05", accountId: C, mode: "ranked" }),
    ).toEqual({
      games: 1,
      byMode: { casual: 0, ranked: 1 },
      account: {
        accountId: C,
        games: 1,
        wins: 0,
        losses: 1,
        byMode: {
          casual: { games: 0, wins: 0, losses: 0 },
          ranked: { games: 1, wins: 0, losses: 1 },
        },
      },
    });
  });

  it("keeps the snapshot after the saved deck is renamed and deleted (no FK)", async () => {
    const deck = await createDeck(db, { name: "Original deck", list: legalList, isLegal: true });
    const renamed = await updateDeck(db, deck.id, {
      name: "Renamed deck",
      list: legalList,
      isLegal: true,
    });
    expect(renamed?.name).toBe("Renamed deck");

    const matchId = randomUUID();
    const stored = await recordMatchHistory(
      db,
      historyInput({
        matchId,
        p1Deck: {
          source: "saved",
          deckId: deck.id,
          name: "Original deck",
          legend: legalList.legend,
          champion: legalList.champion,
        },
      }),
    );
    expect(await deleteDeck(db, deck.id)).toBe(true);
    const read = await getMatchHistory(db, matchId);
    expect(read).toEqual(stored);
    expect(read?.p1Deck).toEqual({
      source: "saved",
      deckId: deck.id,
      name: "Original deck",
      legend: legalList.legend,
      champion: legalList.champion,
    });
  });

  it("persists deckMeta on online_matches and exposes history through PostgresOnlineStore", async () => {
    const room = await createRoom(db, {
      code: `STATS${Math.floor(Math.random() * 1_000_000)}`,
      hostSeat: "p1",
      seats: {
        p1: { name: "Alice", tokenHash: "hash-1", accountId: A },
        p2: { name: "Bob", tokenHash: "hash-2", accountId: B },
      },
    });
    const matchId = randomUUID();
    const deckList: DeckList = legalList;
    const created = await createMatch(db, {
      id: matchId,
      roomId: room.id,
      rematchOf: null,
      config: duelConfig(7) as GameConfigInput,
      deckLists: { p1: deckList, p2: deckList },
      deckMeta: {
        p1: {
          source: "saved",
          deckId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
          name: "Saved meta deck",
          legend: legalList.legend,
          champion: legalList.champion,
        },
        p2: {
          source: "starter",
          deckId: null,
          name: otherStarter.name,
          legend: otherStarter.legend,
          champion: otherStarter.champion,
        },
      },
      defsHash: "defs-hash",
      createdAt: DEC_15,
    });
    expect(created.deckMeta).toEqual({
      p1: {
        source: "saved",
        deckId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
        name: "Saved meta deck",
        legend: legalList.legend,
        champion: legalList.champion,
      },
      p2: {
        source: "starter",
        deckId: null,
        name: otherStarter.name,
        legend: otherStarter.legend,
        champion: otherStarter.champion,
      },
    });
    expect((await getMatch(db, matchId))?.deckMeta).toEqual(created.deckMeta);

    const store = new PostgresOnlineStore({ db });
    const input = historyInput({
      matchId: randomUUID(),
      finishedAt: JAN_01,
      startedAt: JAN_01 - 5_000,
      durationMs: 5_000,
      season: "2027-01",
    });
    const recorded = await store.recordMatchHistory(input);
    expect(await store.getMatchHistory(input.matchId)).toEqual(recorded);
    expect(await store.listMatchHistory({ accountId: A, season: "2027-01" })).toEqual([recorded]);
    expect(await store.getMatchHistorySummary({ accountId: A, season: "2027-01" })).toEqual({
      games: 1,
      byMode: { casual: 1, ranked: 0 },
      account: {
        accountId: A,
        games: 1,
        wins: 1,
        losses: 0,
        byMode: {
          casual: { games: 1, wins: 1, losses: 0 },
          ranked: { games: 0, wins: 0, losses: 0 },
        },
      },
    });
  });
});

class TestConnection implements RoomConnection {
  readonly id: string;
  readonly messages: ServerMessage[] = [];
  accountId?: string;

  constructor(id: string) {
    this.id = id;
  }

  send(message: ServerMessage): void {
    this.messages.push(message);
  }

  close(): void {}
}

function latestSnapshot(connection: TestConnection): MatchSnapshot {
  for (let index = connection.messages.length - 1; index >= 0; index -= 1) {
    const message = connection.messages[index]!;
    if (message.type === "matchStart") return message.snapshot;
    if (message.type === "welcome" && message.snapshot !== undefined) return message.snapshot;
  }
  throw new Error("missing snapshot");
}

function latestSeq(connection: TestConnection): number {
  let seq: number | null = null;
  for (const message of connection.messages) {
    if (message.type === "matchStart") seq = message.snapshot.seq;
    else if (message.type === "welcome" && message.snapshot !== undefined) {
      seq = message.snapshot.seq;
    } else if (message.type === "state") seq = message.seq;
  }
  return seq ?? latestSnapshot(connection).seq;
}

describe("online match ingestion end-to-end over Postgres (#1046)", () => {
  it("records a finished match through RoomManager and keeps it after the room sweep (>40s)", async () => {
    let now = DEC_15;
    const store = new PostgresOnlineStore({ db, now: () => now });
    const errors: unknown[] = [];
    const manager = new RoomManager({
      store,
      now: () => now,
      onError: (error) => errors.push(error),
      sweepIntervalMs: 0,
      schedule: () => ({ cancel() {} }),
      actionTimeoutMs: 600_000,
      disconnectGraceMs: 600_000,
      verifyAccessToken: async (token) =>
        token === "tok-a"
          ? { id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", email: null }
          : token === "tok-b"
            ? { id: "ffffffff-ffff-4fff-8fff-ffffffffffff", email: null }
            : null,
    });
    const v = PROTOCOL_VERSION;
    const p1 = new TestConnection("p1");
    const p2 = new TestConnection("p2");
    const annie: DeckChoice = { kind: "starter", id: "annie" };
    const garen: DeckChoice = { kind: "starter", id: "garen" };
    const hello = (
      action: "create" | "join",
      extra: Omit<Extract<ClientMessage, { type: "hello" }>, "type" | "v" | "action">,
    ) => ({ type: "hello", v, action, ...extra }) as const;

    await manager.handleMessage(
      p1,
      hello("create", { name: "Alice", seed: 7, authToken: "tok-a", deck: annie }),
    );
    const welcome1 = p1.messages.find((message) => message.type === "welcome");
    if (welcome1?.type !== "welcome") throw new Error("missing p1 welcome");
    await manager.handleMessage(
      p2,
      hello("join", { roomCode: welcome1.roomCode, name: "Bob", authToken: "tok-b", deck: garen }),
    );
    await manager.handleMessage(p1, { type: "ready", v, ready: true });
    await manager.handleMessage(p2, { type: "ready", v, ready: true });
    const snapshot = latestSnapshot(p1);
    now += 4_000;
    await manager.handleMessage(p1, {
      type: "intent",
      v,
      intentId: "concede-e2e",
      expectedSeq: latestSeq(p1),
      intent: { type: "concede", seat: "p1" },
    });
    expect(errors).toEqual([]);

    const rows = await store.listMatchHistory({
      accountId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      matchId: snapshot.matchId,
      mode: "casual",
      season: "2026-12",
      startedAt: DEC_15,
      finishedAt: DEC_15 + 4_000,
      durationMs: 4_000,
      endReason: "concede",
      winnerSeat: "p2",
      p1AccountId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      p2AccountId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      winnerAccountId: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      p1Deck: {
        source: "starter",
        deckId: null,
        name: starter.name,
        legend: starter.legend,
        champion: starter.champion,
      },
      p2Deck: {
        source: "starter",
        deckId: null,
        name: otherStarter.name,
        legend: otherStarter.legend,
        champion: otherStarter.champion,
      },
    });

    await manager.handleDisconnect(p1);
    await manager.handleDisconnect(p2);
    await manager.drain();
    now += 41_000;
    await manager.sweepExpired();
    expect(await store.findRoomByCode(welcome1.roomCode)).toBeNull();
    expect(await store.getMatch(snapshot.matchId)).toBeNull();
    expect(await store.getMatchHistory(snapshot.matchId)).toEqual(rows[0]);
    expect(
      await store.listMatchHistory({ accountId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" }),
    ).toHaveLength(1);
  });
});

describe("isolated stats seed helper (#1049)", () => {
  it("seeds accounts, deck, history, ranked and leaderboard rows and cleans up by id", async () => {
    const seed = await seedStatsData({ sql, season: "2000-01" });
    const { accounts } = seed;
    try {
      const profileRows = await sql<{ id: string; display_name: string | null }[]>`
        select id, display_name from profiles
        where id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id})
        order by display_name nulls last, display_name`;
      expect(profileRows).toEqual([
        { id: accounts.player.id, display_name: "Stats Player" },
        { id: accounts.rival.id, display_name: "Stats Rival" },
        { id: accounts.fallback.id, display_name: null },
      ]);

      const deckRows = await sql<{ id: string; owner_id: string; name: string }[]>`
        select id, owner_id, name from decks where id = ${seed.savedDeckId}`;
      expect(deckRows).toEqual([
        { id: seed.savedDeckId, owner_id: accounts.rival.id, name: "Stats Rival Deck" },
      ]);
      const cards = await sql<{ count: number }[]>`
        select count(*)::int as count from deck_cards where deck_id = ${seed.savedDeckId}`;
      expect(cards[0]!.count).toBe(seed.data.savedDeck.cards.length);

      const casual = await getMatchHistory(db, seed.matchIds.casual);
      expect(casual).toMatchObject({
        matchId: seed.matchIds.casual,
        roomId: seed.data.ids.roomIds.casual,
        mode: "casual",
        season: seed.season,
        endReason: "victory",
        winnerSeat: "p1",
        p1AccountId: accounts.player.id,
        p2AccountId: accounts.rival.id,
        winnerAccountId: accounts.player.id,
        p1Deck: { source: "starter", deckId: null },
        p2Deck: { source: "saved", deckId: seed.savedDeckId, name: "Stats Rival Deck" },
      });
      const ranked = await getMatchHistory(db, seed.matchIds.ranked);
      expect(ranked).toMatchObject({
        matchId: seed.rankedMatchId,
        roomId: seed.data.ids.roomIds.ranked,
        mode: "ranked",
        season: seed.season,
        endReason: "concede",
        winnerSeat: "p2",
        p1AccountId: accounts.rival.id,
        p2AccountId: accounts.player.id,
        winnerAccountId: accounts.player.id,
      });

      const leaderboard = await getRankedLeaderboard(db, {
        season: seed.season,
        currentSeason: seed.season,
        limit: 50,
        viewerAccountId: accounts.player.id,
      });
      expect(
        leaderboard.entries.map((entry) => ({
          displayName: entry.displayName,
          rating: entry.rating,
          games: entry.games,
          wins: entry.wins,
          losses: entry.losses,
        })),
      ).toEqual(seed.data.leaderboardOrder);
      expect(leaderboard.entries[2]?.provisional).toBe(true);
      expect(leaderboard.me).toMatchObject({
        rank: 2,
        displayName: "Stats Player",
        rating: 1420,
        provisional: false,
      });
      const serialized = JSON.stringify(leaderboard);
      for (const account of [accounts.player, accounts.rival, accounts.fallback]) {
        expect(serialized).not.toContain(account.id);
        expect(serialized).not.toContain(account.email);
      }
      expect(serialized).not.toContain("@test.local");
    } finally {
      await seed.cleanup();
    }

    // cleanup is idempotent and removes every seeded row (decoupled history included).
    await seed.cleanup();
    expect(await getMatchHistory(db, seed.matchIds.casual)).toBeNull();
    expect(await getMatchHistory(db, seed.matchIds.ranked)).toBeNull();
    const counts = await sql<
      {
        ranked_match: number;
        ranked_profile: number;
        deck: number;
        deck_card: number;
        profile: number;
        auth_user: number;
      }[]
    >`
      select
        (select count(*)::int from ranked_matches where match_id = ${seed.rankedMatchId}) as ranked_match,
        (select count(*)::int from ranked_profiles
          where season = ${seed.season}
            and account_id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id})) as ranked_profile,
        (select count(*)::int from decks where id = ${seed.savedDeckId}) as deck,
        (select count(*)::int from deck_cards where deck_id = ${seed.savedDeckId}) as deck_card,
        (select count(*)::int from profiles
          where id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id})) as profile,
        (select count(*)::int from auth.users
          where id in (${accounts.player.id}, ${accounts.rival.id}, ${accounts.fallback.id})) as auth_user`;
    expect(counts).toEqual([
      {
        ranked_match: 0,
        ranked_profile: 0,
        deck: 0,
        deck_card: 0,
        profile: 0,
        auth_user: 0,
      },
    ]);
    await seed.close();
  });
});
