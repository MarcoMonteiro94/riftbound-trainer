import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  getRankedProfile,
  listRankedLeaderboard,
  listRankedMatches,
  recordRankedMatch,
} from "@/lib/db/ranked";
import { PostgresOnlineStore } from "@/server/online/postgres-store";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_ranked_test_${randomUUID().replaceAll("-", "")}`;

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

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const DEC = Date.UTC(2026, 11, 15, 12, 0, 0);
const JAN = Date.UTC(2027, 0, 1, 0, 0, 0);

describe("ranked persistence (#1008)", () => {
  it("returns null before the first match and applies Elo once, idempotently by matchId", async () => {
    expect(await getRankedProfile(db, A, "2026-12")).toBeNull();

    const matchId = randomUUID();
    const first = await recordRankedMatch(db, {
      matchId,
      accountP1: A,
      accountP2: B,
      winnerSeat: "p1",
      reason: "concede",
      now: DEC,
    });
    expect(first.applied).toBe(true);
    expect(first.match).toMatchObject({
      matchId,
      season: "2026-12",
      accountP1: A,
      accountP2: B,
      winnerSeat: "p1",
      winnerAccountId: A,
      reason: "concede",
      p1RatingBefore: 1500,
      p1RatingAfter: 1516,
      p2RatingBefore: 1500,
      p2RatingAfter: 1484,
      createdAt: DEC,
    });
    expect(first.p1).toMatchObject({
      accountId: A,
      season: "2026-12",
      rating: 1516,
      peakRating: 1516,
      games: 1,
      wins: 1,
      losses: 0,
    });
    expect(first.p2).toMatchObject({
      accountId: B,
      season: "2026-12",
      rating: 1484,
      peakRating: 1500,
      games: 1,
      wins: 0,
      losses: 1,
    });
    expect(await getRankedProfile(db, A, "2026-12")).toEqual(first.p1);
    expect(await getRankedProfile(db, B, "2026-12")).toEqual(first.p2);

    // The match row stores both accounts, winner and before/after ratings.
    const history = await listRankedMatches(db, { season: "2026-12" });
    expect(history).toEqual([first.match]);

    // Repeating the same match (reconnect/rematch race) never changes ratings.
    const again = await recordRankedMatch(db, {
      matchId,
      accountP1: A,
      accountP2: B,
      winnerSeat: "p2",
      reason: "victory",
      now: JAN,
    });
    expect(again.applied).toBe(false);
    expect(again.match).toEqual(first.match);
    expect((await getRankedProfile(db, A, "2026-12"))?.rating).toBe(1516);
    expect((await getRankedProfile(db, A, "2026-12"))?.games).toBe(1);
    // A duplicate call never creates the next season's rows.
    expect(await getRankedProfile(db, A, "2027-01")).toBeNull();
    expect(await listRankedMatches(db, { season: "2026-12" })).toHaveLength(1);
  });

  it("serializes concurrent finish notifications for the same matchId", async () => {
    const p1 = "33333333-3333-4333-8333-333333333333";
    const p2 = "44444444-4444-4444-8444-444444444444";
    const matchId = randomUUID();
    const secondPool = new Pool({ connectionString: withDatabase(url!, dbName), max: 1 });
    const secondDb = drizzle(secondPool);
    try {
      const results = await Promise.all([
        recordRankedMatch(db, {
          matchId,
          accountP1: p1,
          accountP2: p2,
          winnerSeat: "p2",
          reason: "victory",
          now: DEC,
        }),
        recordRankedMatch(secondDb, {
          matchId,
          accountP1: p1,
          accountP2: p2,
          winnerSeat: "p2",
          reason: "victory",
          now: DEC,
        }),
      ]);
      expect(results.map((result) => result.applied).sort()).toEqual([false, true]);
      expect(await getRankedProfile(db, p1, "2026-12")).toMatchObject({
        rating: 1484,
        games: 1,
        losses: 1,
      });
      expect(await getRankedProfile(db, p2, "2026-12")).toMatchObject({
        rating: 1516,
        games: 1,
        wins: 1,
      });
      expect(await listRankedMatches(db, { accountId: p1, season: "2026-12" })).toHaveLength(1);
    } finally {
      await secondPool.end();
    }
  });

  it("resets rating to 1500 in a new UTC month and preserves the previous season", async () => {
    const p1 = "55555555-5555-4555-8555-555555555555";
    const p2 = "66666666-6666-4666-8666-666666666666";
    const decMatch = randomUUID();
    const janMatch = randomUUID();
    await recordRankedMatch(db, {
      matchId: decMatch,
      accountP1: p1,
      accountP2: p2,
      winnerSeat: "p1",
      reason: "victory",
      now: Date.UTC(2026, 11, 31, 23, 59, 59),
    });
    await recordRankedMatch(db, {
      matchId: janMatch,
      accountP1: p1,
      accountP2: p2,
      winnerSeat: "p2",
      reason: "concede",
      now: JAN,
    });
    expect(await getRankedProfile(db, p1, "2026-12")).toMatchObject({
      season: "2026-12",
      rating: 1516,
      games: 1,
      wins: 1,
      losses: 0,
    });
    expect(await getRankedProfile(db, p1, "2027-01")).toMatchObject({
      season: "2027-01",
      rating: 1484,
      peakRating: 1500,
      games: 1,
      wins: 0,
      losses: 1,
    });
    expect(await getRankedProfile(db, p2, "2027-01")).toMatchObject({
      season: "2027-01",
      rating: 1516,
      peakRating: 1516,
      games: 1,
      wins: 1,
      losses: 0,
    });
    expect(await listRankedMatches(db, { accountId: p1, season: "2026-12" })).toEqual([
      expect.objectContaining({ matchId: decMatch, season: "2026-12" }),
    ]);
    expect(await listRankedMatches(db, { accountId: p1, season: "2027-01" })).toEqual([
      expect.objectContaining({ matchId: janMatch, season: "2027-01" }),
    ]);
  });

  it("keeps a deterministic leaderboard per season", async () => {
    const season = "2026-10";
    const now = Date.UTC(2026, 9, 10, 0, 0, 19);
    const accounts = [
      "77777777-7777-4777-8777-777777777777",
      "88888888-8888-4888-8888-888888888888",
      "99999999-9999-4999-8999-999999999999",
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    ];
    for (let index = 0; index < accounts.length; index += 1) {
      await recordRankedMatch(db, {
        matchId: randomUUID(),
        accountP1: accounts[index]!,
        accountP2: accounts[(index + 1) % accounts.length]!,
        winnerSeat: "p1",
        reason: "victory",
        now,
      });
    }
    const board = await listRankedLeaderboard(db, season);
    expect(board.length).toBeGreaterThanOrEqual(4);
    for (let index = 1; index < board.length; index += 1) {
      const prev = board[index - 1]!;
      const current = board[index]!;
      expect(prev.rating > current.rating || prev.rating === current.rating).toBe(true);
      if (prev.rating === current.rating) {
        expect(prev.games >= current.games).toBe(true);
        if (prev.games === current.games) expect(prev.accountId <= current.accountId).toBe(true);
      }
    }
    expect(await listRankedLeaderboard(db, season, 2)).toHaveLength(2);
    expect(await listRankedLeaderboard(db, "2099-01")).toEqual([]);
  });

  it("works through PostgresOnlineStore including room mode and persisted seat accounts", async () => {
    const store = new PostgresOnlineStore({ db, now: () => DEC });
    const accountP1 = randomUUID();
    const accountP2 = randomUUID();
    const room = await store.createRoom({
      code: `RKD${roomSeq()}`,
      hostSeat: "p1",
      seats: {
        p1: { name: "Ada", tokenHash: "h1", accountId: accountP1 },
        p2: { name: "Bob", tokenHash: "h2", accountId: accountP2 },
      },
      mode: "ranked",
    });
    expect(room.mode).toBe("ranked");
    expect(room.seats.p1?.accountId).toBe(accountP1);
    const reloaded = await store.findRoomByCode(room.code);
    expect(reloaded).toMatchObject({
      mode: "ranked",
      seats: {
        p1: { name: "Ada", tokenHash: "h1", accountId: accountP1 },
        p2: { name: "Bob", tokenHash: "h2", accountId: accountP2 },
      },
    });

    const matchId = randomUUID();
    const result = await store.recordRankedMatch({
      matchId,
      accountP1,
      accountP2,
      winnerSeat: "p1",
      reason: "victory",
      now: DEC,
    });
    expect(result.applied).toBe(true);
    expect(await store.getRankedProfile(accountP1, "2026-12")).toMatchObject({ rating: 1516 });
    expect(await store.listRankedLeaderboard("2026-12")).toEqual(
      expect.arrayContaining([expect.objectContaining({ accountId: accountP1, rating: 1516 })]),
    );
    expect(await store.listRankedMatches({ accountId: accountP2, season: "2026-12" })).toEqual([
      expect.objectContaining({ matchId, p2RatingAfter: 1484 }),
    ]);
  });

  it("enables RLS with no third-party policies and no access for an unprivileged role", async () => {
    const flags = await sql<{ relname: string; relrowsecurity: boolean }[]>`
      select relname, relrowsecurity from pg_class
      where relname in ('ranked_profiles', 'ranked_matches')
      order by relname
    `;
    expect(flags).toEqual([
      { relname: "ranked_matches", relrowsecurity: true },
      { relname: "ranked_profiles", relrowsecurity: true },
    ]);
    const policies = await sql<{ count: number }[]>`
      select count(*)::int as count from pg_policies
      where tablename in ('ranked_profiles', 'ranked_matches')
    `;
    expect(policies[0]?.count).toBe(0);

    const role = `rb_rls_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    await admin.unsafe(`create role ${role} nologin`);
    try {
      await sql.unsafe(`grant usage on schema public to ${role}`);
      await sql.unsafe(`grant select on table ranked_profiles, ranked_matches to ${role}`);
      const txResult = await sql.begin(async (tx) => {
        await tx.unsafe(`set local role ${role}`);
        const profiles = await tx<{ count: number }[]>`
          select count(*)::int as count from ranked_profiles
        `;
        const matches = await tx<{ count: number }[]>`
          select count(*)::int as count from ranked_matches
        `;
        return { profiles: profiles[0]?.count, matches: matches[0]?.count };
      });
      expect(txResult).toEqual({ profiles: 0, matches: 0 });
      // The owner (server) still sees all rows.
      const ownerCount = await sql<{ count: number }[]>`
        select count(*)::int as count from ranked_profiles
      `;
      expect(ownerCount[0]!.count).toBeGreaterThan(0);
    } finally {
      await admin.unsafe(`drop role if exists ${role}`).catch(() => {});
    }
  });
});

let roomCodeCounter = 0;
function roomSeq(): string {
  roomCodeCounter += 1;
  return `000${roomCodeCounter}`;
}
