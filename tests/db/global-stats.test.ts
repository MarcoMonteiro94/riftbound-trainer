import { randomUUID } from "node:crypto";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getGlobalStats } from "@/lib/db/global-stats";
import { recordMatchHistory } from "@/lib/db/history";
import { rankedProfiles } from "@/lib/db/schema";
import type { MatchHistoryInput } from "@/lib/sim/online/history";
import { assertStatsTestDatabase } from "../support/stats-database";
import type { DeckMeta } from "@/lib/sim/online/decks";
import { parseGlobalStatsQueryParams, type GlobalStatsQuery } from "@/lib/stats/global";
import { STATS_SEASON_ERROR } from "@/lib/stats/period";
import { NOT_ENOUGH_GAMES_LABEL } from "@/lib/stats/sample";

const url = assertStatsTestDatabase(process.env.DATABASE_URL).url;

const MIGRATIONS = path.resolve(__dirname, "../../supabase/migrations");
const dbName = `rb_global_stats_test_${randomUUID().replaceAll("-", "")}`;

function withDatabase(base: string, name: string): string {
  const u = new URL(base);
  u.pathname = `/${name}`;
  return u.toString();
}

let admin: postgres.Sql;
let sql: postgres.Sql;
let db: NodePgDatabase;
let pool: Pool;

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const DAY = 86_400_000;
const DEC_16 = Date.UTC(2026, 11, 16, 12, 0, 0);
const DEC_18 = Date.UTC(2026, 11, 18, 12, 0, 0);
const DEC_13_12 = NOW - 7 * DAY;
const DEC_10 = Date.UTC(2026, 11, 10, 12, 0, 0);
const NOV_20_12 = NOW - 30 * DAY;
const NOV_15 = Date.UTC(2026, 10, 15, 12, 0, 0);
const NOV_05 = Date.UTC(2026, 10, 5, 12, 0, 0);

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";
const E = "55555555-5555-4555-8555-555555555555";
const D1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const D2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const D3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const STARTER: DeckMeta = {
  source: "starter",
  deckId: null,
  name: "Annie Starter",
  legend: "Annie",
  champion: "Garen",
};
const BOB_D1: DeckMeta = {
  source: "saved",
  deckId: D1,
  name: "Bob Aggro",
  legend: "Annie",
  champion: "Jinx",
};
const RAMP: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "Ramp",
  legend: "Garen",
  champion: "Darius",
};
const D2_OLD: DeckMeta = {
  source: "saved",
  deckId: D2,
  name: "Old Saved",
  legend: "Annie",
  champion: "Jinx",
};
const D2_RENAMED: DeckMeta = { ...D2_OLD, name: "Renamed Deck" };
const ROOKIE: DeckMeta = {
  source: "custom",
  deckId: null,
  name: "Rookie",
  legend: "Garen",
  champion: "Lux",
};
const T_D3: DeckMeta = {
  source: "saved",
  deckId: D3,
  name: "Ranked Test Deck",
  legend: "Lux",
  champion: "Garen",
};

function matchInput(
  finishedAt: number,
  p1AccountId: string | null,
  p2AccountId: string | null,
  mode: "casual" | "ranked",
  winnerSeat: "p1" | "p2",
  p1Deck: DeckMeta,
  p2Deck: DeckMeta,
): MatchHistoryInput {
  const winnerAccountId = winnerSeat === "p1" ? p1AccountId : p2AccountId;
  if (winnerAccountId === null) throw new Error("winner must have an account");
  return {
    matchId: randomUUID(),
    roomId: randomUUID(),
    rematchOf: null,
    mode,
    season: new Date(finishedAt).toISOString().slice(0, 7),
    startedAt: finishedAt - 60_000,
    finishedAt,
    durationMs: 60_000,
    endReason: "victory",
    winnerSeat,
    p1AccountId,
    p2AccountId,
    winnerAccountId,
    p1Deck,
    p2Deck,
  };
}

const MATCHES: MatchHistoryInput[] = [
  matchInput(NOW, A, B, "casual", "p1", STARTER, BOB_D1),
  matchInput(DEC_13_12, C, D, "casual", "p2", RAMP, STARTER),
  matchInput(DEC_10, A, B, "ranked", "p1", D2_OLD, STARTER),
  matchInput(DEC_16, B, A, "ranked", "p1", D2_RENAMED, RAMP),
  matchInput(NOV_15, C, D, "casual", "p1", RAMP, STARTER),
  matchInput(NOV_05, D, C, "ranked", "p1", STARTER, RAMP),
  matchInput(NOV_20_12, A, C, "casual", "p2", RAMP, STARTER),
  matchInput(DEC_18, null, E, "casual", "p2", ROOKIE, STARTER),
  matchInput(DEC_18, E, A, "ranked", "p1", T_D3, STARTER),
];

beforeAll(async () => {
  admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  sql = postgres(withDatabase(url, dbName), { max: 1, onnotice: () => {} });
  pool = new Pool({ connectionString: withDatabase(url, dbName), max: 1 });
  db = drizzle(pool);
  await migrate(db, { migrationsFolder: MIGRATIONS });

  for (const input of MATCHES) await recordMatchHistory(db, input);

  await db.insert(rankedProfiles).values([
    { accountId: A, season: "2026-12", rating: 950, peakRating: 950, games: 3, wins: 1, losses: 2 },
    {
      accountId: B,
      season: "2026-12",
      rating: 1099,
      peakRating: 1099,
      games: 1,
      wins: 1,
      losses: 0,
    },
    {
      accountId: C,
      season: "2026-12",
      rating: 1200,
      peakRating: 1200,
      games: 0,
      wins: 0,
      losses: 0,
    },
    {
      accountId: D,
      season: "2026-12",
      rating: 1250,
      peakRating: 1250,
      games: 2,
      wins: 1,
      losses: 1,
    },
    {
      accountId: E,
      season: "2026-12",
      rating: 1299,
      peakRating: 1299,
      games: 1,
      wins: 0,
      losses: 1,
    },
    {
      accountId: "66666666-6666-4666-8666-666666666666",
      season: "2026-12",
      rating: 1600,
      peakRating: 1600,
      games: 4,
      wins: 3,
      losses: 1,
    },
    {
      accountId: "77777777-7777-4777-8777-777777777777",
      season: "2026-12",
      rating: 2000,
      peakRating: 2000,
      games: 1,
      wins: 1,
      losses: 0,
    },
    {
      accountId: "88888888-8888-4888-8888-888888888888",
      season: "2026-11",
      rating: 1400,
      peakRating: 1400,
      games: 1,
      wins: 1,
      losses: 0,
    },
    {
      accountId: "99999999-9999-4999-8999-999999999999",
      season: "2026-11",
      rating: 1450,
      peakRating: 1450,
      games: 2,
      wins: 1,
      losses: 1,
    },
  ]);
});

afterAll(async () => {
  await pool?.end();
  await sql?.end();
  await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
  await admin?.end();
});

function query(params: string, now = NOW): GlobalStatsQuery {
  const parsed = parseGlobalStatsQueryParams(new URLSearchParams(params), now);
  if (!parsed.ok) throw new Error(`invalid test query: ${params}`);
  return parsed.value;
}

async function stats(params: string, now = NOW) {
  return getGlobalStats(db, query(params, now));
}

describe("global stats repository over match_history (#1102)", () => {
  it("aggregates all-time totals, modes, legends, champions, deck pairs and decks", async () => {
    const payload = await stats("");
    expect(payload).toMatchObject({
      period: "all",
      season: null,
      mode: "all",
      currentSeason: "2026-12",
      periodLabel: "All time (UTC)",
    });
    expect(payload.totals).toEqual({
      matches: 9,
      activePlayers: 5,
      games: 18,
      wins: 9,
      losses: 9,
      winRate: null,
      lowSample: false,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(payload.byMode).toEqual({
      casual: { matches: 5, activePlayers: 5 },
      ranked: { matches: 4, activePlayers: 5 },
    });

    expect(payload.legends).toEqual([
      {
        legend: "Annie",
        games: 11,
        wins: 7,
        losses: 4,
        winRate: null,
        lowSample: false,
        notice: NOT_ENOUGH_GAMES_LABEL,
      },
      {
        legend: "Garen",
        games: 6,
        wins: 1,
        losses: 5,
        winRate: null,
        lowSample: false,
        notice: NOT_ENOUGH_GAMES_LABEL,
      },
      {
        legend: "Lux",
        games: 1,
        wins: 1,
        losses: 0,
        winRate: null,
        lowSample: true,
        notice: NOT_ENOUGH_GAMES_LABEL,
      },
    ]);

    expect(payload.champions.map((row) => [row.champion, row.games, row.wins])).toEqual([
      ["Garen", 9, 6],
      ["Darius", 5, 1],
      ["Jinx", 3, 2],
      ["Lux", 1, 0],
    ]);
    expect(payload.champions[3]?.lowSample).toBe(true);

    expect(payload.deckPairs.map((row) => [row.legend, row.champion, row.games, row.wins])).toEqual(
      [
        ["Annie", "Garen", 8, 5],
        ["Garen", "Darius", 5, 1],
        ["Annie", "Jinx", 3, 2],
        ["Lux", "Garen", 1, 1],
        ["Garen", "Lux", 1, 0],
      ],
    );

    expect(
      payload.topDecks.map((row) => [
        row.name,
        row.source,
        row.legend,
        row.champion,
        row.games,
        row.wins,
        row.lowSample,
      ]),
    ).toEqual([
      ["Annie Starter", "starter", "Annie", "Garen", 8, 5, false],
      ["Ramp", "custom", "Garen", "Darius", 5, 1, false],
      ["Renamed Deck", "saved", "Annie", "Jinx", 2, 2, true],
      ["Ranked Test Deck", "saved", "Lux", "Garen", 1, 1, true],
      ["Rookie", "custom", "Garen", "Lux", 1, 0, true],
      ["Bob Aggro", "saved", "Annie", "Jinx", 1, 0, true],
    ]);
    expect(payload.topDecks.every((row) => row.winRate === null)).toBe(true);
    expect(payload.topDecks.every((row) => row.notice === NOT_ENOUGH_GAMES_LABEL)).toBe(true);
  });

  it("applies inclusive UTC 7d/30d windows and season boundaries", async () => {
    const week = await stats("period=7d");
    expect(week.totals).toMatchObject({
      matches: 5,
      activePlayers: 5,
      games: 10,
      winRate: null,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(week.byMode).toEqual({
      casual: { matches: 3, activePlayers: 5 },
      ranked: { matches: 2, activePlayers: 3 },
    });
    expect(week.legends.map((row) => [row.legend, row.games, row.wins])).toEqual([
      ["Annie", 6, 4],
      ["Garen", 3, 0],
      ["Lux", 1, 1],
    ]);
    expect(week.champions.map((row) => [row.champion, row.games, row.wins])).toEqual([
      ["Garen", 5, 4],
      ["Jinx", 2, 1],
      ["Darius", 2, 0],
      ["Lux", 1, 0],
    ]);
    expect(week.periodLabel).toBe("Last 7 days (UTC)");

    // M2 sits exactly at now - 7 days and is still inside the inclusive window.
    const oneMsEarlier = await stats("period=7d", NOW - 1);
    expect(oneMsEarlier.totals.matches).toBe(4);

    const month = await stats("period=30d");
    expect(month.totals).toMatchObject({ matches: 7, activePlayers: 5 });
    expect(month.byMode).toEqual({
      casual: { matches: 4, activePlayers: 5 },
      ranked: { matches: 3, activePlayers: 3 },
    });
    expect(month.periodLabel).toBe("Last 30 days (UTC)");

    const november = await stats("period=season&season=2026-11");
    expect(november.totals).toMatchObject({ matches: 3, activePlayers: 3 });
    expect(november.byMode).toEqual({
      casual: { matches: 2, activePlayers: 3 },
      ranked: { matches: 1, activePlayers: 2 },
    });
    expect(november.season).toBe("2026-11");
    expect(november.periodLabel).toBe("November 2026 (UTC)");

    const december = await stats("period=season");
    expect(december.season).toBe("2026-12");
    expect(december.totals.matches).toBe(6);
    expect(december.periodLabel).toBe("December 2026 (UTC)");
  });

  it("filters by mode but keeps the byMode split across the whole period", async () => {
    const casual = await stats("mode=casual");
    expect(casual.totals).toMatchObject({ matches: 5, activePlayers: 5, games: 10 });
    expect(casual.byMode).toEqual({
      casual: { matches: 5, activePlayers: 5 },
      ranked: { matches: 4, activePlayers: 5 },
    });
    expect(casual.legends.map((row) => row.legend)).toEqual(["Annie", "Garen"]);
    expect(casual.legends[0]).toMatchObject({
      games: 6,
      wins: 4,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(casual.rankedDistribution).toBeNull();

    const ranked = await stats("mode=ranked");
    expect(ranked.totals).toMatchObject({ matches: 4, activePlayers: 5, games: 8 });
    expect(ranked.legends.map((row) => row.legend)).toEqual(["Annie", "Garen", "Lux"]);
    expect(ranked.champions.find((row) => row.champion === "Jinx")).toMatchObject({
      games: 2,
      wins: 2,
      losses: 0,
    });
    expect(ranked.topDecks.find((row) => row.name === "Ranked Test Deck")).toMatchObject({
      games: 1,
      wins: 1,
    });
    expect(ranked.rankedDistribution).not.toBeNull();
  });

  it("buckets ranked ratings per season, ignores zero-game profiles and applies the mode guard", async () => {
    const current = await stats("mode=ranked");
    expect(current.rankedDistribution).toEqual({
      season: "2026-12",
      totalPlayers: 6,
      buckets: [
        { key: "under-1000", label: "Under 1000", minRating: 0, maxRating: 999, count: 1 },
        { key: "1000-1099", label: "1000–1099", minRating: 1000, maxRating: 1099, count: 1 },
        { key: "1100-1199", label: "1100–1199", minRating: 1100, maxRating: 1199, count: 0 },
        { key: "1200-1299", label: "1200–1299", minRating: 1200, maxRating: 1299, count: 2 },
        { key: "1300-1399", label: "1300–1399", minRating: 1300, maxRating: 1399, count: 0 },
        { key: "1400-1499", label: "1400–1499", minRating: 1400, maxRating: 1499, count: 0 },
        { key: "1500-1599", label: "1500–1599", minRating: 1500, maxRating: 1599, count: 0 },
        { key: "1600-plus", label: "1600+", minRating: 1600, maxRating: null, count: 2 },
      ],
    });

    const november = await stats("period=season&season=2026-11&mode=ranked");
    expect(november.rankedDistribution).toMatchObject({
      season: "2026-11",
      totalPlayers: 2,
    });
    expect(
      november.rankedDistribution?.buckets.find((bucket) => bucket.key === "1400-1499")?.count,
    ).toBe(2);
  });

  it("rejects season year 0000 at the parser instead of sending it to timestamptz", () => {
    expect(
      parseGlobalStatsQueryParams(new URLSearchParams("period=season&season=0000-01"), NOW),
    ).toEqual({ ok: false, field: "season", error: STATS_SEASON_ERROR });
  });

  it("returns a valid empty state for a period with no matches or ranked players", async () => {
    const empty = await stats("period=season&season=2019-01");
    expect(empty.totals).toEqual({
      matches: 0,
      activePlayers: 0,
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      lowSample: true,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(empty.byMode).toEqual({
      casual: { matches: 0, activePlayers: 0 },
      ranked: { matches: 0, activePlayers: 0 },
    });
    expect(empty.legends).toEqual([]);
    expect(empty.champions).toEqual([]);
    expect(empty.deckPairs).toEqual([]);
    expect(empty.topDecks).toEqual([]);
    expect(empty.rankedDistribution?.totalPlayers).toBe(0);
    expect(empty.rankedDistribution?.season).toBe("2019-01");
    expect(empty.rankedDistribution?.buckets.every((bucket) => bucket.count === 0)).toBe(true);
  });

  it("never exposes accounts, emails, deck ids or deck card lists", async () => {
    const payload = await stats("");
    const serialized = JSON.stringify(payload);
    for (const account of [A, B, C, D, E]) expect(serialized).not.toContain(account);
    for (const deckId of [D1, D2, D3]) expect(serialized).not.toContain(deckId);
    expect(serialized).not.toContain("@");
    expect(serialized).not.toContain("accountId");
    expect(serialized).not.toContain("deckId");
    expect(serialized).not.toContain("deck_id");
    for (const row of payload.topDecks) {
      expect(Object.keys(row).sort()).toEqual([
        "champion",
        "games",
        "legend",
        "losses",
        "lowSample",
        "name",
        "notice",
        "source",
        "winRate",
        "wins",
      ]);
    }
  });
});
