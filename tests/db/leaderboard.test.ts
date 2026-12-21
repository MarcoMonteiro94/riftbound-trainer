import { randomUUID } from "node:crypto";
import path from "node:path";
import { eq } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { profiles, rankedMatches, rankedProfiles } from "@/lib/db/schema";

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error("DATABASE_URL is not set: `pnpm test:db` needs a Postgres (see .env.example)");
}

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_leaderboard_test_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const E = "55555555-5555-4555-8555-555555555555";
const F = "66666666-6666-4666-8666-666666666666";
const G = "77777777-7777-4777-8777-777777777777";

const season = "2026-12";
const past = "2025-11";

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });

  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, 'a@test.local', '{"display_name":"Player One"}'::jsonb),
      (${B}, 'b@test.local', '{"display_name":"Rival Two"}'::jsonb),
      (${C}, null, '{}'::jsonb),
      (${E}, 'e@test.local', '{"display_name":"Low Rated"}'::jsonb),
      (${F}, 'f@test.local', '{"display_name":"Other Season"}'::jsonb),
      (${G}, 'g@test.local', '{"display_name":"Zero Games"}'::jsonb)`;
  await db.update(profiles).set({ displayName: "   " }).where(eq(profiles.id, C));

  await db.insert(rankedProfiles).values([
    { accountId: A, season, rating: 1350, peakRating: 1380, games: 12, wins: 8, losses: 4 },
    { accountId: B, season, rating: 1500, peakRating: 1520, games: 15, wins: 10, losses: 5 },
    { accountId: C, season, rating: 1350, peakRating: 1360, games: 12, wins: 6, losses: 6 },
    { accountId: D, season, rating: 1250, peakRating: 1260, games: 3, wins: 1, losses: 2 },
    { accountId: E, season, rating: 1100, peakRating: 1200, games: 20, wins: 5, losses: 15 },
    { accountId: F, season: past, rating: 1800, peakRating: 1810, games: 30, wins: 20, losses: 10 },
    { accountId: G, season, rating: 1300, peakRating: 1300, games: 0, wins: 0, losses: 0 },
  ]);

  const match = (accountP1: string, accountP2: string, matchSeason: string) => ({
    matchId: randomUUID(),
    season: matchSeason,
    accountP1,
    accountP2,
    winnerSeat: "p1",
    winnerAccountId: accountP1,
    reason: "victory",
    p1RatingBefore: 1200,
    p1RatingAfter: 1216,
    p2RatingBefore: 1200,
    p2RatingAfter: 1184,
    createdAt: new Date("2026-12-10T12:00:00Z"),
  });
  await db.insert(rankedMatches).values([match(A, B, season), match(F, E, past)]);
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

describe("ranked leaderboard repository (#1048)", () => {
  it("rejects season year 0000 in ranked_profiles and ranked_matches checks", async () => {
    await expect(
      db.insert(rankedProfiles).values({ accountId: D, season: "0000-01" }),
    ).rejects.toThrow();
    await expect(
      db.insert(rankedMatches).values({
        matchId: randomUUID(),
        season: "0000-01",
        accountP1: A,
        accountP2: B,
        winnerSeat: "p1",
        winnerAccountId: A,
        reason: "victory",
        p1RatingBefore: 1200,
        p1RatingAfter: 1216,
        p2RatingBefore: 1200,
        p2RatingAfter: 1184,
      }),
    ).rejects.toThrow();
  });

  it("orders deterministically, paginates and computes the viewer rank outside the page", async () => {
    const payload = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 3,
      viewerAccountId: D,
    });
    expect(payload.season).toBe(season);
    expect(payload.currentSeason).toBe(season);
    expect(payload.seasons).toEqual([season, past]);
    // Zero-game rows never appear; rating desc, games desc, account id asc.
    expect(payload.entries).toEqual([
      {
        rank: 1,
        displayName: "Rival Two",
        rating: 1500,
        peakRating: 1520,
        games: 15,
        wins: 10,
        losses: 5,
        provisional: false,
      },
      {
        rank: 2,
        displayName: "Player One",
        rating: 1350,
        peakRating: 1380,
        games: 12,
        wins: 8,
        losses: 4,
        provisional: false,
      },
      {
        rank: 3,
        displayName: "Player",
        rating: 1350,
        peakRating: 1360,
        games: 12,
        wins: 6,
        losses: 6,
        provisional: false,
      },
    ]);
    expect(payload.me).toEqual({
      rank: 4,
      displayName: "Player",
      rating: 1250,
      peakRating: 1260,
      games: 3,
      wins: 1,
      losses: 2,
      provisional: true,
    });

    const again = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 3,
      viewerAccountId: D,
    });
    expect(again).toEqual(payload);
  });

  it("returns the full season order with limit above the roster and marks provisional", async () => {
    const payload = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: null,
    });
    expect(payload.entries.map((entry) => [entry.rank, entry.displayName, entry.rating])).toEqual([
      [1, "Rival Two", 1500],
      [2, "Player One", 1350],
      [3, "Player", 1350],
      [4, "Player", 1250],
      [5, "Low Rated", 1100],
    ]);
    expect(payload.entries[3]?.provisional).toBe(true);
    expect(payload.entries[0]?.provisional).toBe(false);
    expect(payload.me).toBeNull();
    expect(payload.entries.some((entry) => entry.displayName === "Zero Games")).toBe(false);
  });

  it("isolates past seasons and keeps the selected and current seasons in the selector", async () => {
    const pastPayload = await getRankedLeaderboard(db, {
      season: past,
      currentSeason: season,
      limit: 50,
      viewerAccountId: F,
    });
    expect(pastPayload.entries).toHaveLength(1);
    expect(pastPayload.entries[0]).toMatchObject({
      rank: 1,
      displayName: "Other Season",
      rating: 1800,
    });
    expect(pastPayload.me).toMatchObject({ rank: 1, displayName: "Other Season" });
    expect(pastPayload.seasons).toEqual([season, past]);

    const emptyPayload = await getRankedLeaderboard(db, {
      season: "2024-03",
      currentSeason: season,
      limit: 50,
      viewerAccountId: A,
    });
    expect(emptyPayload.entries).toEqual([]);
    expect(emptyPayload.me).toBeNull();
    expect(emptyPayload.seasons).toEqual([season, past, "2024-03"]);
  });

  it("returns null for viewers without a ranked profile or without games", async () => {
    const noGames = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: G,
    });
    expect(noGames.me).toBeNull();
    const stranger = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: "99999999-9999-4999-8999-999999999999",
    });
    expect(stranger.me).toBeNull();
    const otherSeason = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: F,
    });
    expect(otherSeason.me).toBeNull();
  });

  it("never projects account ids, emails or private profile columns", async () => {
    const payload = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: A,
    });
    expect(payload.me?.displayName).toBe("Player One");
    expect(Object.keys(payload.me ?? {}).sort()).toEqual([
      "displayName",
      "games",
      "losses",
      "peakRating",
      "provisional",
      "rank",
      "rating",
      "wins",
    ]);
    for (const entry of payload.entries) {
      expect(Object.keys(entry)).not.toContain("accountId");
      expect(Object.keys(entry)).not.toContain("email");
    }
    const serialized = JSON.stringify(payload);
    for (const accountId of [A, B, C, D, E, F, G]) {
      expect(serialized).not.toContain(accountId);
    }
    expect(serialized).not.toContain("@test.local");
  });
});
