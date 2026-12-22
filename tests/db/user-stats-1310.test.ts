import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getRankedLeaderboard } from "@/lib/db/leaderboard";
import { getUserMatchDetail, getUserStats, listUserMatches } from "@/lib/db/user-stats";
import { decks, matchHistory, profiles, rankedMatches, rankedProfiles } from "@/lib/db/schema";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();
let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

const CUR = "2026-12";
const PREV = "2026-11";
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);

const V = "13100000-0000-4000-8000-000000000001";
const O = "13100000-0000-4000-8000-000000000002";
const TIED = "13100000-0000-4000-8000-000000000003";
const LEAD = "13100000-0000-4000-8000-000000000004";
const DEL = "13100000-0000-4000-8000-000000000005";
const N = "13100000-0000-4000-8000-000000000006";
const Q = "13100000-0000-4000-8000-000000000007";

const SAVED_DECK_ID = "1310f000-0000-4000-8000-000000000001";

const CUR_RANKED_WIN = "13101000-0000-4000-8000-000000000001";
const CUR_JINX_WIN = "13101000-0000-4000-8000-000000000002";
const CUR_CASUAL_LOSS = "13101000-0000-4000-8000-000000000003";
const PREV_RANKED_LOSS = "13101000-0000-4000-8000-000000000004";
const PREV_CASUAL_WIN = "13101000-0000-4000-8000-000000000005";
const N_PREV_WIN = "13101000-0000-4000-8000-000000000006";
const ALL_RANGE = { period: "all", season: null, startMs: null, endMs: null } as const;

type MatchInsert = typeof matchHistory.$inferInsert;

function qMatchId(i: number): string {
  return `13102000-0000-4000-8000-${String(i).padStart(12, "0")}`;
}

type DeckFields = Pick<
  MatchInsert,
  | "p1DeckSource"
  | "p1DeckId"
  | "p1DeckName"
  | "p1Legend"
  | "p1Champion"
  | "p2DeckSource"
  | "p2DeckId"
  | "p2DeckName"
  | "p2Legend"
  | "p2Champion"
>;

function deck(overrides: Partial<DeckFields> = {}): DeckFields {
  return {
    p1DeckSource: "custom",
    p1DeckId: null,
    p1DeckName: "Annie Default",
    p1Legend: "Annie",
    p1Champion: "Annie",
    p2DeckSource: "custom",
    p2DeckId: null,
    p2DeckName: "Garen Default",
    p2Legend: "Garen",
    p2Champion: "Garen",
    ...overrides,
  };
}

type MatchRowOverrides = Omit<Partial<MatchInsert>, "finishedAt" | "startedAt"> & {
  readonly finishedAt: number;
};

function matchRow(matchId: string, overrides: MatchRowOverrides): MatchInsert {
  const { finishedAt, ...rest } = overrides;
  return {
    matchId,
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: CUR,
    startedAt: new Date(finishedAt - 60_000),
    finishedAt: new Date(finishedAt),
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: V,
    p2AccountId: O,
    winnerAccountId: V,
    p1DeckSource: "custom",
    p1DeckId: null,
    p1DeckName: "Annie Default",
    p1Legend: "Annie",
    p1Champion: "Annie",
    p2DeckSource: "custom",
    p2DeckId: null,
    p2DeckName: "Garen Default",
    p2Legend: "Garen",
    p2Champion: "Garen",
    createdAt: new Date(finishedAt),
    ...rest,
  };
}

async function insertSavedDeck(): Promise<void> {
  await db
    .insert(decks)
    .values({
      id: SAVED_DECK_ID,
      ownerId: V,
      name: "Ranked Annie A",
      legend: "Annie",
      champion: "Annie",
    })
    .onConflictDoNothing();
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_user_stats_1310", { url });
  sql = testDb.sql;
  db = testDb.db;

  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${V}, 'viewer@test.local', '{}'::jsonb),
      (${O}, 'rival@test.local', '{}'::jsonb),
      (${TIED}, 'tied@test.local', '{}'::jsonb),
      (${LEAD}, 'leader@test.local', '{}'::jsonb),
      (${DEL}, 'deleted@test.local', '{}'::jsonb),
      (${N}, 'new@test.local', '{}'::jsonb),
      (${Q}, 'bulk@test.local', '{}'::jsonb)`;
  await db.update(profiles).set({ displayName: "Viewer One" }).where(eq(profiles.id, V));
  await db.update(profiles).set({ displayName: "Rival O" }).where(eq(profiles.id, O));
  await db.update(profiles).set({ displayName: "Leader One" }).where(eq(profiles.id, LEAD));
  await db.update(profiles).set({ displayName: "Deleted Player" }).where(eq(profiles.id, DEL));

  // Deleted account: auth.users -> cascade profiles; match_history keeps the UUID.
  await sql`delete from auth.users where id = ${DEL}`;

  await insertSavedDeck();

  await db.insert(rankedProfiles).values([
    { accountId: LEAD, season: CUR, rating: 1600, peakRating: 1620, games: 5, wins: 5, losses: 0 },
    { accountId: V, season: CUR, rating: 1500, peakRating: 1540, games: 4, wins: 3, losses: 1 },
    { accountId: TIED, season: CUR, rating: 1500, peakRating: 1510, games: 4, wins: 2, losses: 2 },
    {
      accountId: Q,
      season: CUR,
      rating: 1300,
      peakRating: 1350,
      games: 300,
      wins: 150,
      losses: 150,
    },
    { accountId: LEAD, season: PREV, rating: 1600, peakRating: 1600, games: 2, wins: 2, losses: 0 },
    { accountId: N, season: PREV, rating: 1512, peakRating: 1520, games: 3, wins: 2, losses: 1 },
    { accountId: V, season: PREV, rating: 1480, peakRating: 1520, games: 3, wins: 1, losses: 2 },
  ]);

  await db.insert(matchHistory).values([
    matchRow(CUR_RANKED_WIN, {
      finishedAt: NOW - 10 * DAY,
      mode: "ranked",
      winnerSeat: "p1",
      winnerAccountId: V,
      ...deck({
        p1DeckSource: "saved",
        p1DeckId: SAVED_DECK_ID,
        p1DeckName: "Ranked Annie A",
        p1Legend: "Annie",
        p2DeckName: "Secret Rival Deck",
        p2Legend: "Garen",
      }),
      firstPlayer: "p1",
      turns: 9,
      p1Score: 8,
      p2Score: 5,
      p1Battlefield: "Zaun Warrens",
      p2Battlefield: "Minefield",
      p1OpeningHand: ["Gust", "Rebuke"],
      p2OpeningHand: ["OPPONENT SECRET CARD"],
      p1MulliganReturned: ["Rebuke"],
      p2MulliganReturned: ["OPPONENT SECRET CARD"],
      p1HandKept: ["Gust", "Rebuke"],
      p2HandKept: ["OPPONENT SECRET CARD"],
      detailsRecordedAt: new Date(NOW - 10 * DAY),
    }),
    matchRow(CUR_JINX_WIN, {
      finishedAt: NOW - 5 * DAY,
      winnerSeat: "p2",
      p1AccountId: DEL,
      p2AccountId: V,
      winnerAccountId: V,
      ...deck({
        p1DeckName: "Deleted Fiora Deck",
        p1Legend: "Fiora",
        p1Champion: "Fiora",
        p2DeckSource: "starter",
        p2DeckName: "Jinx Starter",
        p2Legend: "Jinx",
        p2Champion: "Jinx",
      }),
      firstPlayer: "p1",
      turns: 11,
      p1Score: 5,
      p2Score: 7,
      p1Battlefield: "The Grand Plaza",
      p2Battlefield: "Altar to Unity",
      p1OpeningHand: ["OPPONENT SECRET CARD"],
      p2OpeningHand: ["Flash", "Soulgorger"],
      p1MulliganReturned: ["OPPONENT SECRET CARD"],
      p2MulliganReturned: [],
      p1HandKept: ["OPPONENT SECRET CARD"],
      p2HandKept: ["Flash", "Soulgorger"],
      detailsRecordedAt: new Date(NOW - 5 * DAY),
    }),
    matchRow(CUR_CASUAL_LOSS, {
      finishedAt: NOW - DAY,
      winnerSeat: "p1",
      winnerAccountId: O,
      p1AccountId: O,
      p2AccountId: V,
      ...deck({
        p1DeckName: "Garen Aggro",
        p1Legend: "Garen",
        p2DeckSource: "saved",
        p2DeckId: SAVED_DECK_ID,
        p2DeckName: "Annie Casual B",
        p2Legend: "Annie",
      }),
      // Legacy match: no details columns.
      detailsRecordedAt: null,
    }),
    matchRow(PREV_RANKED_LOSS, {
      finishedAt: Date.UTC(2026, 10, 10, 12, 0, 0),
      season: PREV,
      mode: "ranked",
      winnerSeat: "p1",
      winnerAccountId: LEAD,
      p1AccountId: LEAD,
      p2AccountId: V,
      ...deck({
        p1DeckName: "Leader Garen",
        p1Legend: "Garen",
        p2DeckName: "Viktor Winter",
        p2Legend: "Viktor",
      }),
    }),
    matchRow(PREV_CASUAL_WIN, {
      finishedAt: Date.UTC(2026, 10, 20, 12, 0, 0),
      season: PREV,
      winnerSeat: "p1",
      winnerAccountId: V,
      p1AccountId: V,
      p2AccountId: O,
      ...deck({
        p1DeckName: "Annie November",
        p1Legend: "Annie",
        p2DeckName: "Rival November Deck",
        p2Legend: "Garen",
      }),
    }),
    // Gravada na temporada PREV, mas finalizada em dezembro: o filtro de
    // temporada usa a coluna `season`, nunca a data de finished_at.
    matchRow(N_PREV_WIN, {
      finishedAt: Date.UTC(2026, 11, 5, 12, 0, 0),
      season: PREV,
      winnerSeat: "p1",
      winnerAccountId: N,
      p1AccountId: N,
      p2AccountId: O,
      ...deck({ p1DeckName: "N November", p1Legend: "Annie" }),
    }),
  ]);

  await db.insert(rankedMatches).values([
    {
      matchId: CUR_RANKED_WIN,
      season: CUR,
      accountP1: V,
      accountP2: O,
      winnerSeat: "p1",
      winnerAccountId: V,
      reason: "victory",
      p1RatingBefore: 1484,
      p1RatingAfter: 1500,
      p2RatingBefore: 1516,
      p2RatingAfter: 1500,
    },
    {
      matchId: PREV_RANKED_LOSS,
      season: PREV,
      accountP1: LEAD,
      accountP2: V,
      winnerSeat: "p1",
      winnerAccountId: LEAD,
      reason: "victory",
      p1RatingBefore: 1500,
      p1RatingAfter: 1516,
      p2RatingBefore: 1496,
      p2RatingAfter: 1480,
    },
  ]);

  // Bulk account: 300 matches (and 300 ranked rows) to prove no per-match queries.
  const bulkHistory: MatchInsert[] = [];
  const bulkRanked: (typeof rankedMatches.$inferInsert)[] = [];
  for (let i = 1; i <= 300; i += 1) {
    const matchId = qMatchId(i);
    const finishedAt = NOW - i * 60_000;
    const p1Wins = i % 2 === 0;
    bulkHistory.push(
      matchRow(matchId, {
        finishedAt,
        mode: "ranked",
        winnerSeat: "p1",
        winnerAccountId: Q,
        p1AccountId: Q,
        p2AccountId: O,
        ...deck({ p1DeckName: "Q Deck", p1Legend: "Annie" }),
      }),
    );
    bulkRanked.push({
      matchId,
      season: CUR,
      accountP1: Q,
      accountP2: O,
      winnerSeat: p1Wins ? "p1" : "p2",
      winnerAccountId: p1Wins ? Q : O,
      reason: "victory",
      p1RatingBefore: 1500,
      p1RatingAfter: 1500,
      p2RatingBefore: 1500,
      p2RatingAfter: 1500,
    });
  }
  await db.insert(matchHistory).values(bulkHistory);
  await db.insert(rankedMatches).values(bulkRanked);
});

afterAll(async () => {
  await testDb?.drop();
});

describe("user profile stats API (#1310)", () => {
  it("handles two seasons, both modes, points, Legends and legacy fields", async () => {
    const current = await getUserStats(db, {
      accountId: V,
      mode: "all",
      season: CUR,
      currentSeason: CUR,
    });
    expect(current).toMatchObject({
      season: CUR,
      seasonEndsAt: "2026-12-31T23:59:59.999Z",
      seasons: [CUR, PREV],
      totals: { games: 3, wins: 2, losses: 1, winRate: 2 / 3 },
      streak: { kind: "loss", length: 1 },
      last10: ["loss", "win", "win"],
      ranked: {
        season: CUR,
        position: 2,
        points: 1500,
        peak: 1540,
        wins: 3,
        losses: 1,
        games: 4,
        final: false,
        rating: 1500,
        peakRating: 1540,
        rank: 2,
      },
      previous: null,
      games: 5,
      wins: 3,
      losses: 2,
    });
    expect(current.legends).toEqual([
      { legend: "Annie", games: 2, wins: 1, losses: 1, lastDeckName: "Annie Casual B" },
      { legend: "Jinx", games: 1, wins: 1, losses: 0, lastDeckName: "Jinx Starter" },
    ]);
    expect(current.points).toHaveLength(1);
    expect(current.points[0]).toMatchObject({
      id: CUR_RANKED_WIN,
      season: CUR,
      before: 1484,
      after: 1500,
      result: "win",
      yourLegend: "Annie",
      opponentLegend: "Garen",
      opponentName: "Rival O",
    });

    const past = await getUserStats(db, {
      accountId: V,
      mode: "all",
      season: PREV,
      currentSeason: CUR,
    });
    expect(past).not.toHaveProperty("seasonEndsAt");
    expect(past.totals).toEqual({ games: 2, wins: 1, losses: 1, winRate: 0.5 });
    expect(past.last10).toEqual(["win", "loss"]);
    expect(past.ranked).toMatchObject({ season: PREV, position: 3, points: 1480, final: true });
    expect(past.points).toHaveLength(1);
    expect(past.points[0]).toMatchObject({
      id: PREV_RANKED_LOSS,
      before: 1496,
      after: 1480,
      result: "loss",
      yourLegend: "Viktor",
      opponentLegend: "Garen",
      opponentName: "Leader One",
    });
    expect(past.previous).toBeNull();

    const casual = await getUserStats(db, {
      accountId: V,
      mode: "casual",
      season: CUR,
      currentSeason: CUR,
    });
    expect(casual.totals).toEqual({ games: 2, wins: 1, losses: 1, winRate: 0.5 });
    expect(casual.points).toEqual([]);
    expect(casual.ranked?.position).toBe(2);
    expect(casual.ranked?.points).toBe(1500);
    expect(casual.legends.map((entry) => entry.legend)).toEqual(["Jinx", "Annie"]);

    const ranked = await getUserStats(db, {
      accountId: V,
      mode: "ranked",
      season: CUR,
      currentSeason: CUR,
    });
    expect(ranked.totals).toEqual({ games: 1, wins: 1, losses: 0, winRate: 1 });
    expect(ranked.points).toHaveLength(1);
    expect(ranked.legends).toEqual([
      { legend: "Annie", games: 1, wins: 1, losses: 0, lastDeckName: "Ranked Annie A" },
    ]);

    const all = await getUserStats(db, {
      accountId: V,
      mode: "all",
      season: "all",
      currentSeason: CUR,
    });
    expect(all.ranked?.season).toBe(CUR);
    expect(all.ranked?.position).toBe(2);
    expect(all.points.map((point) => point.id)).toEqual([PREV_RANKED_LOSS, CUR_RANKED_WIN]);
    expect(all.totals.games).toBe(5);
  });

  it("shares the leaderboard tie rule (tied points share position)", async () => {
    const viewer = await getUserStats(db, {
      accountId: V,
      mode: "all",
      season: CUR,
      currentSeason: CUR,
    });
    const tied = await getUserStats(db, {
      accountId: TIED,
      mode: "all",
      season: CUR,
      currentSeason: CUR,
    });
    const leaderboard = await getRankedLeaderboard(db, {
      season: CUR,
      currentSeason: CUR,
      limit: 10,
      viewerAccountId: V,
    });
    expect(viewer.ranked?.position).toBe(2);
    expect(tied.ranked?.position).toBe(2);
    expect(leaderboard.me?.rank).toBe(viewer.ranked?.position);
  });

  it("filters matches by the recorded season even when finished_at is in another month", async () => {
    const prev = await listUserMatches(db, {
      accountId: N,
      mode: "all",
      range: ALL_RANGE,
      season: PREV,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(prev.items.map((item) => item.matchId)).toEqual([N_PREV_WIN]);
    const cur = await listUserMatches(db, {
      accountId: N,
      mode: "all",
      range: ALL_RANGE,
      season: CUR,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(cur.items).toEqual([]);
    const prevStats = await getUserStats(db, {
      accountId: N,
      mode: "all",
      season: PREV,
      currentSeason: CUR,
    });
    expect(prevStats.totals.games).toBe(1);
    const curStats = await getUserStats(db, {
      accountId: N,
      mode: "all",
      season: CUR,
      currentSeason: CUR,
    });
    expect(curStats.totals.games).toBe(0);
  });

  it("shows the previous season summary for a fresh current season", async () => {
    const fresh = await getUserStats(db, {
      accountId: N,
      mode: "all",
      season: CUR,
      currentSeason: CUR,
    });
    expect(fresh.seasons).toEqual([CUR, PREV]);
    expect(fresh.totals).toEqual({ games: 0, wins: 0, losses: 0, winRate: null });
    expect(fresh.ranked).toBeNull();
    expect(fresh.previous).toEqual({
      season: PREV,
      position: 2,
      points: 1512,
      peak: 1520,
      totals: { games: 1, wins: 1, losses: 0, winRate: 1 },
      last10: ["win"],
    });
  });

  it("never leaks opponent hand, cards or deck name, and returns null for a deleted opponent", async () => {
    const stats = await getUserStats(db, {
      accountId: V,
      mode: "all",
      season: CUR,
      currentSeason: CUR,
    });
    const list = await listUserMatches(db, {
      accountId: V,
      mode: "all",
      range: ALL_RANGE,
      season: null,
      legend: null,
      cursor: null,
      limit: 20,
    });
    const detail = await getUserMatchDetail(db, { accountId: V, matchId: CUR_RANKED_WIN });
    const deletedDetail = await getUserMatchDetail(db, { accountId: V, matchId: CUR_JINX_WIN });
    for (const payload of [stats, list, detail, deletedDetail]) {
      const text = JSON.stringify(payload);
      expect(text).not.toContain("OPPONENT SECRET CARD");
      expect(text).not.toContain("Secret Rival Deck");
      expect(text).not.toContain("Deleted Fiora Deck");
      expect(text).not.toContain(DEL);
      expect(text).not.toContain(V);
      expect(text).not.toContain("P2");
    }
    for (const item of list.items) {
      expect(Object.keys(item.opponentDeck).sort()).toEqual(["champion", "legend"]);
      if (item.opponent !== null) {
        expect(Object.keys(item.opponent).sort()).toEqual(["displayName", "legend"]);
      }
    }
    const jinx = list.items.find((item) => item.matchId === CUR_JINX_WIN);
    expect(jinx?.opponent).toBeNull();
    expect(deletedDetail?.opponent).toBeNull();
    expect(deletedDetail?.opponentDeck).toEqual({ legend: "Fiora", champion: "Fiora" });
  });
});

describe("user matches filters, score/turns and detail (#1310)", () => {
  it("filters by the viewer's own Legend and projects score/turns/null on old matches", async () => {
    const list = await listUserMatches(db, {
      accountId: V,
      mode: "all",
      range: ALL_RANGE,
      season: null,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(list.items.map((item) => item.matchId)).toEqual([
      CUR_CASUAL_LOSS,
      CUR_JINX_WIN,
      CUR_RANKED_WIN,
      PREV_CASUAL_WIN,
      PREV_RANKED_LOSS,
    ]);
    const rankedWin = list.items.find((item) => item.matchId === CUR_RANKED_WIN);
    expect(rankedWin?.score).toEqual({ you: 8, opponent: 5 });
    expect(rankedWin?.turns).toBe(9);
    const legacy = list.items.find((item) => item.matchId === CUR_CASUAL_LOSS);
    expect(legacy?.score).toBeNull();
    expect(legacy?.turns).toBeNull();

    const annie = await listUserMatches(db, {
      accountId: V,
      mode: "all",
      range: ALL_RANGE,
      season: null,
      legend: "Annie",
      cursor: null,
      limit: 20,
    });
    expect(annie.items.map((item) => item.matchId)).toEqual([
      CUR_CASUAL_LOSS,
      CUR_RANKED_WIN,
      PREV_CASUAL_WIN,
    ]);
    const jinx = await listUserMatches(db, {
      accountId: V,
      mode: "all",
      range: ALL_RANGE,
      season: null,
      legend: "Jinx",
      cursor: null,
      limit: 20,
    });
    expect(jinx.items.map((item) => item.matchId)).toEqual([CUR_JINX_WIN]);
    // Opponent's Legend must never match: "Garen" is only on the rival's deck here.
    const garen = await listUserMatches(db, {
      accountId: V,
      mode: "all",
      range: ALL_RANGE,
      season: null,
      legend: "Garen",
      cursor: null,
      limit: 20,
    });
    expect(garen.items).toEqual([]);
  });

  it("returns opening hand, first player, battlefields, mulligan, points and deck existence", async () => {
    const detail = await getUserMatchDetail(db, { accountId: V, matchId: CUR_RANKED_WIN });
    expect(detail).toMatchObject({
      matchId: CUR_RANKED_WIN,
      result: "win",
      score: { you: 8, opponent: 5 },
      turns: 9,
      ratings: {
        you: { before: 1484, after: 1500 },
        opponent: { before: 1516, after: 1500 },
      },
      details: {
        firstPlayer: "you",
        battlefields: { you: "Zaun Warrens", opponent: "Minefield" },
        openingHand: ["Gust", "Rebuke"],
        mulliganCount: 1,
        points: { before: 1484, after: 1500 },
        deckExists: true,
      },
    });

    const p2Detail = await getUserMatchDetail(db, { accountId: V, matchId: CUR_JINX_WIN });
    expect(p2Detail).toMatchObject({
      opponent: null,
      score: { you: 7, opponent: 5 },
      turns: 11,
      details: {
        firstPlayer: "opponent",
        battlefields: { you: "Altar to Unity", opponent: "The Grand Plaza" },
        openingHand: ["Flash", "Soulgorger"],
        mulliganCount: 0,
        points: null,
        deckExists: true,
      },
    });
    expect(JSON.stringify(p2Detail)).not.toContain("OPPONENT SECRET CARD");

    const legacy = await getUserMatchDetail(db, { accountId: V, matchId: CUR_CASUAL_LOSS });
    expect(legacy).toMatchObject({
      score: null,
      turns: null,
      ratings: null,
      details: null,
    });

    try {
      await db.delete(decks).where(eq(decks.id, SAVED_DECK_ID));
      const deletedDeck = await getUserMatchDetail(db, { accountId: V, matchId: CUR_RANKED_WIN });
      expect(deletedDeck?.details?.deckExists).toBe(false);
    } finally {
      await insertSavedDeck();
    }
  });
});

describe("query budget with 300 matches (#1310)", () => {
  async function countQueries<T>(fn: () => Promise<T>): Promise<{ result: T; queries: number }> {
    const pool = testDb.pool as unknown as { query: (...args: unknown[]) => unknown };
    const original = pool.query;
    let queries = 0;
    pool.query = function patched(this: unknown, ...args: unknown[]) {
      queries += 1;
      return (original as (...a: unknown[]) => unknown).apply(this, args);
    };
    try {
      const result = await fn();
      return { result, queries };
    } finally {
      pool.query = original;
    }
  }

  it("uses at most 3 queries per route with 300 matches", async () => {
    const stats = await countQueries(() =>
      getUserStats(db, {
        accountId: Q,
        mode: "all",
        season: CUR,
        currentSeason: CUR,
      }),
    );
    expect(stats.queries).toBe(3);
    expect(stats.result.totals.games).toBe(300);
    expect(stats.result.points).toHaveLength(300);

    const list = await countQueries(() =>
      listUserMatches(db, {
        accountId: Q,
        mode: "all",
        range: ALL_RANGE,
        season: null,
        legend: null,
        cursor: null,
        limit: 20,
      }),
    );
    expect(list.queries).toBe(1);
    expect(list.result.items).toHaveLength(20);

    const detail = await countQueries(() =>
      getUserMatchDetail(db, { accountId: Q, matchId: qMatchId(1) }),
    );
    expect(detail.queries).toBe(1);
    expect(detail.result?.matchId).toBe(qMatchId(1));
  });
});
