import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { matchHistory, profiles, rankedMatches, rankedProfiles } from "@/lib/db/schema";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const E = "55555555-5555-4555-8555-555555555555";
const F = "66666666-6666-4666-8666-666666666666";
const G = "77777777-7777-4777-8777-777777777777";

const season = "2026-12";
const past = "2025-11";

interface HistoryOptions {
  readonly p1?: string;
  readonly p2?: string;
  readonly p1Legend?: string;
  readonly p2Legend?: string;
  readonly mode?: "casual" | "ranked";
  readonly season?: string;
  readonly finishedAt?: Date;
}

function historyRow(options: HistoryOptions = {}): typeof matchHistory.$inferInsert {
  const p1 = options.p1 ?? A;
  const p2 = options.p2 ?? B;
  const finishedAt = options.finishedAt ?? new Date("2026-12-10T12:00:00Z");
  const startedAt = new Date(finishedAt.getTime() - 600_000);
  return {
    matchId: randomUUID(),
    roomId: randomUUID(),
    mode: options.mode ?? "ranked",
    season: options.season ?? season,
    startedAt,
    finishedAt,
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: p1,
    p2AccountId: p2,
    winnerAccountId: p1,
    p1DeckSource: "custom",
    p1DeckName: "Hidden Deck P1",
    p1Legend: options.p1Legend ?? "Ahri",
    p1Champion: "Yasuo",
    p2DeckSource: "custom",
    p2DeckName: "Hidden Deck P2",
    p2Legend: options.p2Legend ?? "Jinx",
    p2Champion: "Vi",
  };
}

const B_ENTRY = {
  rank: 1,
  displayName: "Rival Two",
  rating: 1500,
  peakRating: 1520,
  games: 15,
  wins: 10,
  losses: 5,
  legend: "Ahri",
  lastMatchAt: "2026-12-05T10:00:00.000Z",
} as const;

const A_ENTRY = {
  rank: 2,
  displayName: "Player One",
  rating: 1350,
  peakRating: 1380,
  games: 12,
  wins: 8,
  losses: 4,
  legend: "Ahri",
  lastMatchAt: "2026-12-03T10:00:00.000Z",
} as const;

const C_ENTRY = {
  rank: 2,
  displayName: "Player",
  rating: 1350,
  peakRating: 1360,
  games: 12,
  wins: 6,
  losses: 6,
  legend: null,
  lastMatchAt: null,
} as const;

const D_ENTRY = {
  rank: 4,
  displayName: "Player",
  rating: 1250,
  peakRating: 1260,
  games: 3,
  wins: 1,
  losses: 2,
  legend: null,
  lastMatchAt: null,
} as const;

const E_ENTRY = {
  rank: 5,
  displayName: "Low Rated",
  rating: 1100,
  peakRating: 1200,
  games: 20,
  wins: 5,
  losses: 15,
  legend: "Lux",
  lastMatchAt: "2026-12-05T10:00:00.000Z",
} as const;

beforeAll(async () => {
  testDb = await createTestDatabase("rb_leaderboard_test", { url });
  sql = testDb.sql;
  db = testDb.db;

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

  await db.insert(matchHistory).values([
    // A uses Ahri in both seats and Jinx once (most used wins over recency).
    historyRow({
      p1: A,
      p2: B,
      p1Legend: "Ahri",
      p2Legend: "Jinx",
      finishedAt: new Date("2026-12-01T10:00:00Z"),
    }),
    historyRow({
      p1: B,
      p2: A,
      p1Legend: "Jinx",
      p2Legend: "Ahri",
      finishedAt: new Date("2026-12-02T10:00:00Z"),
    }),
    // E is in both seats too; its casual match below must be ignored.
    historyRow({
      p1: A,
      p2: E,
      p1Legend: "Jinx",
      p2Legend: "Lux",
      finishedAt: new Date("2026-12-03T10:00:00Z"),
    }),
    historyRow({
      p1: E,
      p2: B,
      p1Legend: "Lux",
      p2Legend: "Ahri",
      finishedAt: new Date("2026-12-04T10:00:00Z"),
    }),
    historyRow({
      p1: B,
      p2: E,
      p1Legend: "Ahri",
      p2Legend: "Lux",
      finishedAt: new Date("2026-12-05T10:00:00Z"),
    }),
    // B ties Ahri/Jinx at 2 uses each; Ahri was used most recently.
    historyRow({
      p1: D,
      p2: E,
      p1Legend: "Lux",
      p2Legend: "Lux",
      mode: "casual",
      finishedAt: new Date("2026-12-06T10:00:00Z"),
    }),
    // Past season: must not leak into the current board (Yasuo would beat Ahri).
    historyRow({
      p1: F,
      p2: A,
      p1Legend: "Lee Sin",
      p2Legend: "Yasuo",
      season: past,
      finishedAt: new Date("2025-11-15T10:00:00Z"),
    }),
    historyRow({
      p1: F,
      p2: A,
      p1Legend: "Lee Sin",
      p2Legend: "Yasuo",
      season: past,
      finishedAt: new Date("2025-11-16T10:00:00Z"),
    }),
    historyRow({
      p1: F,
      p2: A,
      p1Legend: "Lee Sin",
      p2Legend: "Yasuo",
      season: past,
      finishedAt: new Date("2025-11-17T10:00:00Z"),
    }),
  ]);
});

afterAll(async () => {
  await testDb?.drop();
});

describe("ranked leaderboard repository (#1048, #1299)", () => {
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

  it("orders deterministically, ties ranks, paginates and computes me/ahead outside the page", async () => {
    const payload = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 3,
      viewerAccountId: D,
    });
    expect(payload.season).toBe(season);
    expect(payload.currentSeason).toBe(season);
    expect(payload.seasons).toEqual([season, past]);
    expect(payload.players).toBe(5);
    // Zero-game rows never appear; rating desc, games desc, account id asc.
    expect(payload.entries).toEqual([B_ENTRY, A_ENTRY, C_ENTRY]);
    expect(payload.me).toEqual(D_ENTRY);
    // D is fourth in the season order; ahead is the third row even though tied at rank 2.
    expect(payload.ahead).toEqual(C_ENTRY);

    const again = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 3,
      viewerAccountId: D,
    });
    expect(again).toEqual(payload);
  });

  it("returns the full season order with tied ranks, legends, last matches and total players", async () => {
    const payload = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: null,
    });
    expect(payload.players).toBe(5);
    expect(payload.entries).toEqual([B_ENTRY, A_ENTRY, C_ENTRY, D_ENTRY, E_ENTRY]);
    expect(payload.me).toBeNull();
    expect(payload.ahead).toBeNull();
    expect(payload.entries.map((entry) => entry.displayName)).not.toContain("Zero Games");
    // Rank ties on rating alone: 1, 2, 2, 4, 5.
    expect(payload.entries.map((entry) => entry.rank)).toEqual([1, 2, 2, 4, 5]);
    // B tied Ahri/Jinx at 2 uses and picked the most recently used (Ahri).
    expect(payload.entries[0]?.legend).toBe("Ahri");
    // A used Ahri in both p1 and p2 seats; count beats the more recent Jinx.
    expect(payload.entries[1]?.legend).toBe("Ahri");
    // C has a ranked profile but no match_history row.
    expect(payload.entries[2]?.legend).toBeNull();
    expect(payload.entries[2]?.lastMatchAt).toBeNull();
    // D only played a casual match: ignored for legend and lastMatchAt.
    expect(payload.entries[3]?.legend).toBeNull();
    expect(payload.entries[3]?.lastMatchAt).toBeNull();
    // E's casual match on Dec 6 is ignored; the last Ranked match is Dec 5.
    expect(payload.entries[4]?.legend).toBe("Lux");
    expect(payload.entries[4]?.lastMatchAt).toBe("2026-12-05T10:00:00.000Z");
  });

  it("computes ahead for first place, the middle, ties, outside the limit and no games", async () => {
    const first = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 2,
      viewerAccountId: B,
    });
    expect(first.me).toEqual(B_ENTRY);
    expect(first.ahead).toBeNull();

    const middle = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: A,
    });
    expect(middle.me).toEqual(A_ENTRY);
    expect(middle.ahead).toEqual(B_ENTRY);

    const tied = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: C,
    });
    // C shares rank 2 with A; ahead is still the immediately preceding row.
    expect(tied.me).toEqual(C_ENTRY);
    expect(tied.ahead).toEqual(A_ENTRY);
    expect(tied.ahead?.rank).toBe(tied.me?.rank);

    const belowLimit = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 1,
      viewerAccountId: E,
    });
    expect(belowLimit.entries).toEqual([B_ENTRY]);
    expect(belowLimit.me).toEqual(E_ENTRY);
    expect(belowLimit.ahead).toEqual(D_ENTRY);

    const noGames = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: G,
    });
    expect(noGames.me).toBeNull();
    expect(noGames.ahead).toBeNull();
  });

  it("isolates past seasons and keeps the selected and current seasons in the selector", async () => {
    const pastPayload = await getRankedLeaderboard(db, {
      season: past,
      currentSeason: season,
      limit: 50,
      viewerAccountId: F,
    });
    expect(pastPayload.players).toBe(1);
    expect(pastPayload.entries).toHaveLength(1);
    expect(pastPayload.entries[0]).toEqual({
      rank: 1,
      displayName: "Other Season",
      rating: 1800,
      peakRating: 1810,
      games: 30,
      wins: 20,
      losses: 10,
      legend: "Lee Sin",
      lastMatchAt: "2025-11-17T10:00:00.000Z",
    });
    expect(pastPayload.me).toEqual(pastPayload.entries[0]);
    expect(pastPayload.ahead).toBeNull();
    expect(pastPayload.seasons).toEqual([season, past]);

    const currentForA = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: A,
    });
    // Past-season Yasuo matches never leak into the current season's legend.
    expect(currentForA.me?.legend).toBe("Ahri");

    const emptyPayload = await getRankedLeaderboard(db, {
      season: "2024-03",
      currentSeason: season,
      limit: 50,
      viewerAccountId: A,
    });
    expect(emptyPayload.players).toBe(0);
    expect(emptyPayload.entries).toEqual([]);
    expect(emptyPayload.me).toBeNull();
    expect(emptyPayload.ahead).toBeNull();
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
    expect(noGames.ahead).toBeNull();
    const stranger = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: "99999999-9999-4999-8999-999999999999",
    });
    expect(stranger.me).toBeNull();
    expect(stranger.ahead).toBeNull();
    const otherSeason = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 50,
      viewerAccountId: F,
    });
    expect(otherSeason.me).toBeNull();
    expect(otherSeason.ahead).toBeNull();
  });

  it("accepts limit 500 at the repository boundary", async () => {
    const payload = await getRankedLeaderboard(db, {
      season,
      currentSeason: season,
      limit: 500,
      viewerAccountId: null,
    });
    expect(payload.entries).toHaveLength(5);
  });

  it("never projects account ids, emails, deck names or private profile columns", async () => {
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
      "lastMatchAt",
      "legend",
      "losses",
      "peakRating",
      "rank",
      "rating",
      "wins",
    ]);
    expect(Object.keys(payload.ahead ?? {}).sort()).toEqual([
      "displayName",
      "games",
      "lastMatchAt",
      "legend",
      "losses",
      "peakRating",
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
    expect(serialized).not.toContain("Hidden Deck P1");
    expect(serialized).not.toContain("Hidden Deck P2");
  });
});
