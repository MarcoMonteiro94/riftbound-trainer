import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getUserMatchDetail, getUserStats, listUserMatches } from "@/lib/db/user-stats";
import { matchHistory, profiles, rankedMatches, rankedProfiles } from "@/lib/db/schema";
import { parseMatchCursor } from "@/lib/stats";
import { createTestDatabase, requireDatabaseUrl, type TestDatabase } from "./support/test-database";

const url = requireDatabaseUrl();

let testDb: TestDatabase;
let sql: postgres.Sql;
let db: NodePgDatabase;

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const P = "99999999-9999-4999-8999-999999999999";
const Z = "88888888-8888-4888-8888-888888888888";
const SAVED_DECK_ID = "f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0";

const mA1 = "a1000000-0000-4000-8000-000000000001";
const mA2 = "a1000000-0000-4000-8000-000000000002";
const mA3 = "a1000000-0000-4000-8000-000000000003";
const mA4 = "a1000000-0000-4000-8000-000000000004";
const mA5 = "a1000000-0000-4000-8000-000000000005";
const mBC = "c1000000-0000-4000-8000-000000000001";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const P_MATCH_COUNT = 21;

function pMatchId(index: number): string {
  return `b2000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
}

const ALL_RANGE = { period: "all", season: null, startMs: null, endMs: null } as const;

type MatchInsert = typeof matchHistory.$inferInsert;

function historyRow(
  matchId: string,
  overrides: Partial<MatchInsert> & { startedAt: Date; finishedAt: Date },
): MatchInsert {
  const { startedAt, finishedAt, ...rest } = overrides;
  return {
    matchId,
    roomId: randomUUID(),
    rematchOf: null,
    mode: "casual",
    season: "2026-12",
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    endReason: "victory",
    winnerSeat: "p1",
    p1AccountId: A,
    p2AccountId: B,
    winnerAccountId: A,
    p1DeckSource: "starter",
    p1DeckId: null,
    p1DeckName: "Annie Starter",
    p1Legend: "Annie",
    p1Champion: "Annie",
    p2DeckSource: "starter",
    p2DeckId: null,
    p2DeckName: "Garen Starter",
    p2Legend: "Garen",
    p2Champion: "Garen",
    createdAt: finishedAt,
    ...rest,
    startedAt,
    finishedAt,
  };
}

beforeAll(async () => {
  testDb = await createTestDatabase("rb_user_stats_test", { url });
  sql = testDb.sql;
  db = testDb.db;

  await sql`
    insert into auth.users (id, email, raw_user_meta_data) values
      (${A}, 'alice@test.local', '{"display_name":"Alice"}'::jsonb),
      (${B}, 'rival@test.local', '{"display_name":"Rival Two"}'::jsonb),
      (${C}, 'other@test.local', '{"display_name":"Other Three"}'::jsonb),
      (${E}, 'blank@test.local', '{}'::jsonb)`;
  await db.update(profiles).set({ displayName: "Alice" }).where(eq(profiles.id, A));
  await db.update(profiles).set({ displayName: "Rival Two" }).where(eq(profiles.id, B));
  await db.update(profiles).set({ displayName: "Other Three" }).where(eq(profiles.id, C));
  await db.update(profiles).set({ displayName: "   " }).where(eq(profiles.id, E));

  await db.insert(rankedProfiles).values([
    {
      accountId: B,
      season: "2026-12",
      rating: 1400,
      peakRating: 1450,
      games: 12,
      wins: 8,
      losses: 4,
    },
    {
      accountId: D,
      season: "2026-12",
      rating: 1250,
      peakRating: 1250,
      games: 6,
      wins: 3,
      losses: 3,
    },
    {
      accountId: A,
      season: "2026-12",
      rating: 1250,
      peakRating: 1300,
      games: 4,
      wins: 3,
      losses: 1,
    },
    {
      accountId: C,
      season: "2026-12",
      rating: 1250,
      peakRating: 1250,
      games: 4,
      wins: 1,
      losses: 3,
    },
    {
      accountId: E,
      season: "2026-12",
      rating: 1500,
      peakRating: 1500,
      games: 0,
      wins: 0,
      losses: 0,
    },
  ]);

  const rows: MatchInsert[] = [
    // A loses a ranked match as p1 (saved deck old name).
    historyRow(mA1, {
      startedAt: new Date(NOW - 2 * DAY - 60_000),
      finishedAt: new Date(NOW - 2 * DAY),
      durationMs: 60_000,
      mode: "ranked",
      endReason: "concede",
      winnerSeat: "p2",
      p1AccountId: A,
      p2AccountId: B,
      winnerAccountId: B,
      p1DeckSource: "saved",
      p1DeckId: SAVED_DECK_ID,
      p1DeckName: "Ranked Annie",
      p1Legend: "Annie",
      p1Champion: "Annie",
    }),
    // A wins a ranked match as p2 (saved deck renamed later).
    historyRow(mA2, {
      startedAt: new Date(NOW - DAY - 120_000),
      finishedAt: new Date(NOW - DAY),
      durationMs: 120_000,
      mode: "ranked",
      winnerSeat: "p2",
      p1AccountId: B,
      p2AccountId: A,
      winnerAccountId: A,
      p1DeckSource: "starter",
      p1DeckName: "Garen Starter",
      p1Legend: "Garen",
      p1Champion: "Garen",
      p2DeckSource: "saved",
      p2DeckId: SAVED_DECK_ID,
      p2DeckName: "Ranked Annie Renamed",
      p2Legend: "Annie",
      p2Champion: "Annie",
    }),
    // A beats D, who has no profile row at all (fallback "Player").
    historyRow(mA3, {
      startedAt: new Date(NOW - 3 * HOUR - 30_000),
      finishedAt: new Date(NOW - 3 * HOUR),
      durationMs: 30_000,
      p1AccountId: A,
      p2AccountId: D,
      winnerSeat: "p1",
      winnerAccountId: A,
      p1DeckSource: "custom",
      p1DeckName: "Custom Deck",
      p2DeckSource: "custom",
      p2DeckName: "No Profile Deck",
      p2Legend: "Garen",
      p2Champion: "Garen",
    }),
    // A beats E as p2, where E has a blank display name (fallback "Player").
    historyRow(mA4, {
      startedAt: new Date(NOW - 2 * HOUR - 45_000),
      finishedAt: new Date(NOW - 2 * HOUR),
      durationMs: 45_000,
      winnerSeat: "p2",
      p1AccountId: E,
      p2AccountId: A,
      winnerAccountId: A,
      p1DeckSource: "custom",
      p1DeckName: "Blank Rival Deck",
      p1Legend: "Lux",
      p1Champion: "Lux",
      p2DeckSource: "saved",
      p2DeckId: SAVED_DECK_ID,
      p2DeckName: "Ranked Annie Renamed",
      p2Legend: "Annie",
      p2Champion: "Annie",
    }),
    // Previous season match (excluded by season/30d filters).
    historyRow(mA5, {
      startedAt: new Date(Date.UTC(2026, 10, 15, 12, 0, 0) - 10_000),
      finishedAt: new Date(Date.UTC(2026, 10, 15, 12, 0, 0)),
      durationMs: 10_000,
      season: "2026-11",
      p1AccountId: A,
      p2AccountId: B,
      winnerSeat: "p1",
      winnerAccountId: A,
      p1DeckSource: "starter",
      p1DeckName: "Annie Starter",
      p2DeckName: "Garen Starter",
    }),
    // Match between B and C only: A must never see it.
    historyRow(mBC, {
      startedAt: new Date(NOW - 30 * 60_000 - 5_000),
      finishedAt: new Date(NOW - 30 * 60_000),
      durationMs: 5_000,
      winnerSeat: "p2",
      p1AccountId: B,
      p2AccountId: C,
      winnerAccountId: C,
      p1DeckName: "Garen Starter",
      p1Legend: "Garen",
      p1Champion: "Garen",
      p2DeckSource: "custom",
      p2DeckId: null,
      p2DeckName: "Other Deck",
      p2Legend: "Lux",
      p2Champion: "Lux",
    }),
  ];
  for (let index = 1; index <= P_MATCH_COUNT; index += 1) {
    const group = Math.floor((index - 1) / 3);
    const finished = NOW - group * 1_000;
    rows.push(
      historyRow(pMatchId(index), {
        startedAt: new Date(finished - 5_000),
        finishedAt: new Date(finished),
        durationMs: 5_000,
        p1AccountId: P,
        p2AccountId: C,
        winnerSeat: "p1",
        winnerAccountId: P,
        p1DeckSource: "starter",
        p1DeckName: "P Deck",
        p1Legend: "Annie",
        p1Champion: "Annie",
        p2DeckSource: "custom",
        p2DeckName: "Other Deck",
        p2Legend: "Lux",
        p2Champion: "Lux",
      }),
    );
  }
  await db.insert(matchHistory).values(rows);

  await db.insert(rankedMatches).values([
    {
      matchId: mA1,
      season: "2026-12",
      accountP1: A,
      accountP2: B,
      winnerSeat: "p2",
      winnerAccountId: B,
      reason: "concede",
      p1RatingBefore: 1200,
      p1RatingAfter: 1184,
      p2RatingBefore: 1200,
      p2RatingAfter: 1216,
    },
    {
      matchId: mA2,
      season: "2026-12",
      accountP1: B,
      accountP2: A,
      winnerSeat: "p2",
      winnerAccountId: A,
      reason: "victory",
      p1RatingBefore: 1216,
      p1RatingAfter: 1200,
      p2RatingBefore: 1184,
      p2RatingAfter: 1200,
    },
  ]);
});

afterAll(async () => {
  await testDb?.drop();
});

const ACCOUNT_IDS = [A, B, C, D, E, P, Z];
const EMAILS = ["alice@test.local", "rival@test.local", "other@test.local", "blank@test.local"];

function expectNoAccountPii(value: unknown): void {
  const text = JSON.stringify(value);
  for (const accountId of ACCOUNT_IDS) expect(text).not.toContain(accountId);
  for (const email of EMAILS) expect(text).not.toContain(email);
  expect(text).not.toContain("@");
  expect(text).not.toContain("accountId");
}

describe("user stats repository (#1100)", () => {
  it("aggregates totals by mode, streak, top decks by snapshot and ranked standing", async () => {
    const stats = await getUserStats(db, {
      accountId: A,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    expect(stats).toMatchObject({
      season: "2026-12",
      seasonEndsAt: "2026-12-31T23:59:59.999Z",
      seasons: ["2026-12", "2026-11"],
      totals: { games: 4, wins: 3, losses: 1, winRate: 0.75 },
      streak: { kind: "win", length: 3 },
      last10: ["win", "win", "win", "loss"],
      legends: [
        {
          legend: "Annie",
          games: 4,
          wins: 3,
          losses: 1,
          lastDeckName: "Ranked Annie Renamed",
        },
      ],
      ranked: {
        season: "2026-12",
        position: 2,
        points: 1250,
        peak: 1300,
        games: 4,
        wins: 3,
        losses: 1,
        final: false,
        rating: 1250,
        peakRating: 1300,
        rank: 2,
      },
      previous: null,
      games: 5,
      wins: 4,
      losses: 1,
      winRate: 0.8,
      byMode: {
        casual: { games: 3, wins: 3, losses: 0, winRate: 1 },
        ranked: { games: 2, wins: 1, losses: 1, winRate: 0.5 },
      },
      topDecks: [
        {
          deckSource: "saved",
          deckId: SAVED_DECK_ID,
          deckName: "Ranked Annie Renamed",
          legend: "Annie",
          champion: "Annie",
          games: 3,
          wins: 2,
          losses: 1,
          lowSample: true,
        },
        {
          deckSource: "starter",
          deckId: null,
          deckName: "Annie Starter",
          legend: "Annie",
          champion: "Annie",
          games: 1,
          wins: 1,
          losses: 0,
          lowSample: true,
        },
        {
          deckSource: "custom",
          deckId: null,
          deckName: "Custom Deck",
          legend: "Annie",
          champion: "Annie",
          games: 1,
          wins: 1,
          losses: 0,
          lowSample: true,
        },
      ],
    });
    expect(
      stats.points.map((point) => [point.id, point.result, point.before, point.after]),
    ).toEqual([
      [mA1, "loss", 1200, 1184],
      [mA2, "win", 1184, 1200],
    ]);
    expect(stats.points[0]).toMatchObject({
      season: "2026-12",
      yourLegend: "Annie",
      opponentLegend: "Garen",
      opponentName: "Rival Two",
    });
    expectNoAccountPii(stats);
  });

  it("returns an honest empty summary for new accounts and null for other seasons", async () => {
    const empty = { games: 0, wins: 0, losses: 0, winRate: null };
    expect(
      await getUserStats(db, {
        accountId: Z,
        mode: "all",
        season: "2026-12",
        currentSeason: "2026-12",
      }),
    ).toEqual({
      season: "2026-12",
      seasonEndsAt: "2026-12-31T23:59:59.999Z",
      seasons: ["2026-12"],
      totals: empty,
      streak: null,
      last10: [],
      legends: [],
      ranked: null,
      points: [],
      previous: null,
      ...empty,
      byMode: { casual: empty, ranked: empty },
      topDecks: [],
    });

    const otherSeason = await getUserStats(db, {
      accountId: A,
      mode: "all",
      season: "2026-11",
      currentSeason: "2026-12",
    });
    expect(otherSeason.ranked).toBeNull();
    expect(otherSeason.games).toBe(5);
    expect(otherSeason.totals).toEqual({ games: 1, wins: 1, losses: 0, winRate: 1 });
    expect(otherSeason.previous).toBeNull();
    expect(otherSeason).not.toHaveProperty("seasonEndsAt");

    const zeroGames = await getUserStats(db, {
      accountId: E,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    expect(zeroGames.games).toBe(1);
    expect(zeroGames.losses).toBe(1);
    expect(zeroGames.ranked).toBeNull();
  });

  it("shares positions with tied points like the leaderboard", async () => {
    const a = await getUserStats(db, {
      accountId: A,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    const c = await getUserStats(db, {
      accountId: C,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    const d = await getUserStats(db, {
      accountId: D,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    const b = await getUserStats(db, {
      accountId: B,
      mode: "all",
      season: "2026-12",
      currentSeason: "2026-12",
    });
    expect([
      b.ranked?.position,
      d.ranked?.position,
      a.ranked?.position,
      c.ranked?.position,
    ]).toEqual([1, 2, 2, 2]);
    expect([b.ranked?.rank, d.ranked?.rank, a.ranked?.rank, c.ranked?.rank]).toEqual([1, 2, 2, 2]);
  });
});

describe("user matches keyset list (#1100)", () => {
  it("orders newest first, projects both seats and applies filters", async () => {
    const page = await listUserMatches(db, {
      accountId: A,
      mode: "all",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(page.items.map((item) => item.matchId)).toEqual([mA4, mA3, mA2, mA1, mA5]);
    expect(page.nextCursor).toBeNull();
    expect(page.items[0]).toEqual({
      matchId: mA4,
      mode: "casual",
      result: "win",
      opponent: { displayName: "Player", legend: "Lux" },
      yourDeck: {
        name: "Ranked Annie Renamed",
        legend: "Annie",
        champion: "Annie",
        source: "saved",
      },
      opponentDeck: { legend: "Lux", champion: "Lux" },
      durationMs: 45_000,
      startedAt: new Date(NOW - 2 * HOUR - 45_000).toISOString(),
      finishedAt: new Date(NOW - 2 * HOUR).toISOString(),
      reason: "victory",
      ratingDelta: null,
      season: "2026-12",
      score: null,
      turns: null,
    });
    expect(page.items[1]?.opponent).toBeNull();
    expect(page.items[2]).toMatchObject({
      matchId: mA2,
      mode: "ranked",
      result: "win",
      opponent: { displayName: "Rival Two", legend: "Garen" },
      ratingDelta: 16,
    });
    expect(page.items[3]).toMatchObject({
      matchId: mA1,
      mode: "ranked",
      result: "loss",
      opponent: { displayName: "Rival Two", legend: "Garen" },
      ratingDelta: -16,
      reason: "concede",
    });
    expect(page.items.every((item) => !("accountId" in item))).toBe(true);
    expectNoAccountPii(page);

    const ranked = await listUserMatches(db, {
      accountId: A,
      mode: "ranked",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(ranked.items.map((item) => item.matchId)).toEqual([mA2, mA1]);

    const casual = await listUserMatches(db, {
      accountId: A,
      mode: "casual",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(casual.items.map((item) => item.matchId)).toEqual([mA4, mA3, mA5]);

    const december = await listUserMatches(db, {
      accountId: A,
      mode: "all",
      range: {
        period: "season",
        season: "2026-12",
        startMs: Date.UTC(2026, 11, 1, 0, 0, 0),
        endMs: Date.UTC(2027, 0, 1, 0, 0, 0) - 1,
      },
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(december.items.map((item) => item.matchId)).toEqual([mA4, mA3, mA2, mA1]);

    const november = await listUserMatches(db, {
      accountId: A,
      mode: "all",
      range: {
        period: "season",
        season: "2026-11",
        startMs: Date.UTC(2026, 10, 1, 0, 0, 0),
        endMs: Date.UTC(2026, 11, 1, 0, 0, 0) - 1,
      },
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(november.items.map((item) => item.matchId)).toEqual([mA5]);
  });

  it("never includes another account's match", async () => {
    const page = await listUserMatches(db, {
      accountId: A,
      mode: "all",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 100,
    });
    expect(page.items.map((item) => item.matchId)).not.toContain(mBC);
    const bPage = await listUserMatches(db, {
      accountId: B,
      mode: "all",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 100,
    });
    expect(bPage.items.map((item) => item.matchId)).toContain(mBC);
    expect(bPage.items.some((item) => item.matchId.startsWith("a1000000"))).toBe(true);
    expect(bPage.items.some((item) => item.matchId === mA3)).toBe(false);
  });

  it("pages ties with finished_at + match_id without duplicates or gaps", async () => {
    const expected: string[] = [];
    for (let group = 0; group < P_MATCH_COUNT / 3; group += 1) {
      for (let offset = 3; offset >= 1; offset -= 1) {
        expected.push(pMatchId(group * 3 + offset));
      }
    }

    const seen: string[] = [];
    let cursor = null;
    let pages = 0;
    for (;;) {
      const page = await listUserMatches(db, {
        accountId: P,
        mode: "all",
        range: ALL_RANGE,
        legend: null,
        cursor,
        limit: 2,
      });
      seen.push(...page.items.map((item) => item.matchId));
      pages += 1;
      if (page.nextCursor === null) break;
      const parsed = parseMatchCursor(page.nextCursor);
      expect(parsed.ok).toBe(true);
      cursor = parsed.ok ? parsed.cursor : null;
      if (pages > P_MATCH_COUNT + 2) throw new Error("cursor loop");
    }
    expect(pages).toBe(11);
    expect(seen).toEqual(expected);
    expect(new Set(seen).size).toBe(P_MATCH_COUNT);

    const first = await listUserMatches(db, {
      accountId: P,
      mode: "all",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(first.items).toHaveLength(20);
    expect(first.nextCursor).not.toBeNull();
    const parsed = parseMatchCursor(first.nextCursor);
    expect(parsed.ok).toBe(true);
    const second = await listUserMatches(db, {
      accountId: P,
      mode: "all",
      range: ALL_RANGE,
      legend: null,
      cursor: parsed.ok ? parsed.cursor : null,
      limit: 20,
    });
    expect(second.items.map((item) => item.matchId)).toEqual([pMatchId(19)]);
    expect(second.nextCursor).toBeNull();
  });

  it("applies inclusive period bounds in SQL", async () => {
    const page = await listUserMatches(db, {
      accountId: P,
      mode: "all",
      range: {
        period: "season",
        season: null,
        startMs: NOW - 2_000,
        endMs: NOW - 1_000,
      },
      legend: null,
      cursor: null,
      limit: 20,
    });
    expect(page.items.map((item) => item.matchId)).toEqual([
      pMatchId(6),
      pMatchId(5),
      pMatchId(4),
      pMatchId(9),
      pMatchId(8),
      pMatchId(7),
    ]);

    const empty = await listUserMatches(db, {
      accountId: P,
      mode: "ranked",
      range: ALL_RANGE,
      legend: null,
      cursor: null,
      limit: 2,
    });
    expect(empty).toEqual({ items: [], nextCursor: null });
  });

  it("accepts the last timestamp of year 9999 and rejects out-of-range cursors before SQL", async () => {
    const lastRepresentable = await listUserMatches(db, {
      accountId: P,
      mode: "all",
      range: ALL_RANGE,
      legend: null,
      cursor: { finishedAt: 253402300799999, matchId: pMatchId(1) },
      limit: 100,
    });
    expect(lastRepresentable.items).toHaveLength(P_MATCH_COUNT);
    expect(lastRepresentable.nextCursor).toBeNull();

    for (const finishedAt of [253402300800000, 8640000000000000]) {
      await expect(
        listUserMatches(db, {
          accountId: P,
          mode: "all",
          range: ALL_RANGE,
          legend: null,
          cursor: { finishedAt, matchId: pMatchId(1) },
          limit: 20,
        }),
      ).rejects.toThrow("Invalid cursor.");
    }
  });
});

describe("participant-only match detail (#1100)", () => {
  it("returns the viewer's ranked detail with both ratings and no deck/account internals", async () => {
    const detail = await getUserMatchDetail(db, { accountId: A, matchId: mA2 });
    expect(detail).toEqual({
      matchId: mA2,
      mode: "ranked",
      result: "win",
      opponent: { displayName: "Rival Two", legend: "Garen" },
      yourDeck: {
        name: "Ranked Annie Renamed",
        legend: "Annie",
        champion: "Annie",
        source: "saved",
      },
      opponentDeck: { legend: "Garen", champion: "Garen" },
      durationMs: 120_000,
      startedAt: new Date(NOW - DAY - 120_000).toISOString(),
      finishedAt: new Date(NOW - DAY).toISOString(),
      reason: "victory",
      ratingDelta: 16,
      season: "2026-12",
      score: null,
      turns: null,
      ratings: {
        you: { before: 1184, after: 1200 },
        opponent: { before: 1216, after: 1200 },
      },
      details: null,
    });
    const text = JSON.stringify(detail);
    expect(text).not.toContain(SAVED_DECK_ID);
    for (const key of [
      "intents",
      "log",
      "deckLists",
      "hands",
      "p1DeckId",
      "p2DeckId",
      "roomId",
      "accountId",
    ]) {
      expect(text).not.toContain(key);
    }
    expectNoAccountPii(detail);

    const p1Detail = await getUserMatchDetail(db, { accountId: A, matchId: mA1 });
    expect(p1Detail?.result).toBe("loss");
    expect(p1Detail?.ratingDelta).toBe(-16);
    expect(p1Detail?.ratings).toEqual({
      you: { before: 1200, after: 1184 },
      opponent: { before: 1200, after: 1216 },
    });
  });

  it("returns casual detail without ratings and null for a deleted opponent account", async () => {
    const detail = await getUserMatchDetail(db, { accountId: A, matchId: mA3 });
    expect(detail).toMatchObject({
      matchId: mA3,
      mode: "casual",
      result: "win",
      opponent: null,
      ratingDelta: null,
      ratings: null,
      details: null,
      reason: "victory",
    });
    expect(detail?.yourDeck).toEqual({
      name: "Custom Deck",
      legend: "Annie",
      champion: "Annie",
      source: "custom",
    });
  });

  it("returns null for other accounts' matches and missing match ids", async () => {
    expect(await getUserMatchDetail(db, { accountId: A, matchId: mBC })).toBeNull();
    expect(
      await getUserMatchDetail(db, {
        accountId: A,
        matchId: "10000000-0000-4000-8000-000000000099",
      }),
    ).toBeNull();
    expect(await getUserMatchDetail(db, { accountId: C, matchId: mA2 })).toBeNull();

    const bDetail = await getUserMatchDetail(db, { accountId: B, matchId: mBC });
    expect(bDetail).toMatchObject({
      matchId: mBC,
      result: "loss",
      opponent: { displayName: "Other Three", legend: "Lux" },
      yourDeck: { name: "Garen Starter", legend: "Garen", champion: "Garen", source: "starter" },
      opponentDeck: { legend: "Lux", champion: "Lux" },
      ratings: null,
      details: null,
    });
  });
});
