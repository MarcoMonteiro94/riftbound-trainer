import { describe, expect, it } from "vitest";
import {
  GLOBAL_STATS_MODE_ERROR,
  DEFAULT_GLOBAL_STATS_MODE,
  GLOBAL_STATS_MODES,
  buildRankedDistribution,
  globalStatsModeSchema,
  globalStatsSample,
  globalStatsTotals,
  parseGlobalStatsQueryParams,
  publicDeckSource,
  ratingBucketKey,
  recentSeasonOptions,
  toChampionsRow,
  toDeckPairsRow,
  toDecksRow,
  toLegendsRow,
  RATING_BUCKET_DEFINITIONS,
} from "@/lib/stats/global";
import { STATS_PERIOD_ERROR, STATS_SEASON_ERROR } from "@/lib/stats/period";
import { LOW_SAMPLE_LABEL, NOT_ENOUGH_GAMES_LABEL } from "@/lib/stats/sample";

const NOW = Date.UTC(2026, 11, 20, 12, 0, 0);
const parse = (query: string, now = NOW) =>
  parseGlobalStatsQueryParams(new URLSearchParams(query), now);

describe("global stats query filters (#1102)", () => {
  it("defaults to all periods, all modes and the current UTC season", () => {
    expect(parse("")).toEqual({
      ok: true,
      value: {
        period: "all",
        season: null,
        mode: "all",
        startMs: null,
        endMs: null,
        currentSeason: "2026-12",
        rankedSeason: "2026-12",
      },
    });
    expect(DEFAULT_GLOBAL_STATS_MODE).toBe("all");
    expect(GLOBAL_STATS_MODES).toEqual(["all", "casual", "ranked"]);
  });

  it("ignores unknown params such as accountId/userId", () => {
    const result = parse("period=7d&accountId=abc&userId=def&foo=bar");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ period: "7d", mode: "all" });
    expect(JSON.stringify(result.value)).not.toContain("abc");
    expect(JSON.stringify(result.value)).not.toContain("def");
  });

  it("computes rolling 7d/30d UTC windows inclusive at now", () => {
    const week = parse("period=7d");
    expect(week.ok && week.value).toMatchObject({
      period: "7d",
      season: null,
      startMs: NOW - 7 * 86_400_000,
      endMs: NOW,
      rankedSeason: "2026-12",
    });
    const month = parse("period=30d");
    expect(month.ok && month.value).toMatchObject({
      period: "30d",
      season: null,
      startMs: NOW - 30 * 86_400_000,
      endMs: NOW,
    });
  });

  it("resolves the season period from the query or the current UTC month", () => {
    const explicit = parse("period=season&season=2027-01");
    expect(explicit.ok && explicit.value).toMatchObject({
      period: "season",
      season: "2027-01",
      startMs: Date.UTC(2027, 0, 1, 0, 0, 0),
      endMs: Date.UTC(2027, 1, 1, 0, 0, 0) - 1,
      rankedSeason: "2027-01",
    });
    const defaulted = parse("period=season");
    expect(defaulted.ok && defaulted.value).toMatchObject({
      period: "season",
      season: "2026-12",
      startMs: Date.UTC(2026, 11, 1, 0, 0, 0),
      endMs: Date.UTC(2027, 0, 1, 0, 0, 0) - 1,
      currentSeason: "2026-12",
    });
    const rolled = parse("period=season", Date.UTC(2027, 0, 1, 0, 0, 1));
    expect(rolled.ok && rolled.value.season).toBe("2027-01");
  });

  it("validates season even outside the season period but ignores it in the window", () => {
    const ignored = parse("period=7d&season=2027-01");
    expect(ignored.ok && ignored.value).toMatchObject({ period: "7d", season: null });
    const all = parse("period=all&season=2027-01");
    expect(all.ok && all.value).toMatchObject({ period: "all", season: null });
    const invalid = parse("period=7d&season=2026-13");
    expect(invalid).toEqual({ ok: false, field: "season", error: STATS_SEASON_ERROR });
    expect(parse("period=season&season=0000-01")).toEqual({
      ok: false,
      field: "season",
      error: STATS_SEASON_ERROR,
    });
    expect(parse("period=all&season=0000-12")).toEqual({
      ok: false,
      field: "season",
      error: STATS_SEASON_ERROR,
    });
  });

  it("accepts all/casual/ranked modes and rejects others with an English message", () => {
    for (const mode of GLOBAL_STATS_MODES) {
      const result = parse(`mode=${mode}`);
      expect(result.ok && result.value.mode).toBe(mode);
    }
    expect(globalStatsModeSchema.safeParse("bogus").success).toBe(false);
    expect(parse("mode=bogus")).toEqual({
      ok: false,
      field: "mode",
      error: GLOBAL_STATS_MODE_ERROR,
    });
  });

  it("returns period/season errors before mode errors", () => {
    expect(parse("period=year&mode=bogus")).toEqual({
      ok: false,
      field: "period",
      error: STATS_PERIOD_ERROR,
    });
    expect(parse("period=season&season=bad&mode=bogus")).toEqual({
      ok: false,
      field: "season",
      error: STATS_SEASON_ERROR,
    });
  });
});

describe("global sample thresholds (#1102)", () => {
  it("withholds global win rates below 20 games and marks low sample below 5", () => {
    expect(globalStatsSample(0, 0)).toEqual({
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      lowSample: true,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(globalStatsSample(1, 1)).toMatchObject({
      games: 1,
      wins: 1,
      losses: 0,
      winRate: null,
      lowSample: true,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(globalStatsSample(4, 4)).toMatchObject({ lowSample: true, winRate: null });
    expect(globalStatsSample(5, 5)).toMatchObject({ lowSample: false, winRate: null });
    expect(globalStatsSample(10, 19)).toMatchObject({
      winRate: null,
      lowSample: false,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(globalStatsSample(12, 20)).toEqual({
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    });
    expect(NOT_ENOUGH_GAMES_LABEL).toBe("Not enough games yet");
    expect(LOW_SAMPLE_LABEL).toBe("Low sample");
  });

  it("rejects invalid counts", () => {
    expect(() => globalStatsSample(-1, 1)).toThrow(RangeError);
    expect(() => globalStatsSample(1, -1)).toThrow(RangeError);
    expect(() => globalStatsSample(2, 1)).toThrow(RangeError);
    expect(() => globalStatsSample(1.5, 2)).toThrow(RangeError);
  });

  it("counts two participant sides per match in the global totals", () => {
    expect(globalStatsTotals(0, 0)).toEqual({
      matches: 0,
      activePlayers: 0,
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      lowSample: true,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(globalStatsTotals(1, 2)).toMatchObject({
      matches: 1,
      activePlayers: 2,
      games: 2,
      wins: 1,
      losses: 1,
      winRate: null,
      lowSample: true,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(globalStatsTotals(9, 10)).toMatchObject({ games: 18, winRate: null });
    expect(globalStatsTotals(10, 12)).toMatchObject({
      games: 20,
      wins: 10,
      losses: 10,
      winRate: 0.5,
      lowSample: false,
      notice: null,
    });
    expect(() => globalStatsTotals(-1, 0)).toThrow(RangeError);
    expect(() => globalStatsTotals(1, -1)).toThrow(RangeError);
  });

  it("maps entity rows through the same thresholds without exposing deck ids", () => {
    expect(toLegendsRow("Annie", { games: 19, wins: 10 })).toEqual({
      legend: "Annie",
      games: 19,
      wins: 10,
      losses: 9,
      winRate: null,
      lowSample: false,
      notice: NOT_ENOUGH_GAMES_LABEL,
    });
    expect(toChampionsRow("Garen", { games: 20, wins: 11 })).toMatchObject({
      champion: "Garen",
      winRate: 0.55,
      notice: null,
    });
    expect(toDeckPairsRow("Annie", "Garen", { games: 3, wins: 1 })).toMatchObject({
      legend: "Annie",
      champion: "Garen",
      lowSample: true,
      winRate: null,
    });
    const deck = toDecksRow(
      { name: "Aggro", legend: "Annie", champion: "Garen", source: "saved" },
      { games: 20, wins: 12 },
    );
    expect(deck).toEqual({
      name: "Aggro",
      legend: "Annie",
      champion: "Garen",
      source: "saved",
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
      notice: null,
    });
    expect(Object.keys(deck)).not.toContain("deckId");
    expect(publicDeckSource("starter")).toBe("starter");
    expect(publicDeckSource("saved")).toBe("saved");
    expect(publicDeckSource("custom")).toBe("custom");
    expect(publicDeckSource("other")).toBe("custom");
  });
});

describe("ranked rating distribution (#1102)", () => {
  it("maps ratings into 100-wide buckets with a floor and an open top", () => {
    expect(ratingBucketKey(100)).toBe("under-1000");
    expect(ratingBucketKey(999)).toBe("under-1000");
    expect(ratingBucketKey(1000)).toBe("1000-1099");
    expect(ratingBucketKey(1099)).toBe("1000-1099");
    expect(ratingBucketKey(1100)).toBe("1100-1199");
    expect(ratingBucketKey(1200)).toBe("1200-1299");
    expect(ratingBucketKey(1299)).toBe("1200-1299");
    expect(ratingBucketKey(1300)).toBe("1300-1399");
    expect(ratingBucketKey(1400)).toBe("1400-1499");
    expect(ratingBucketKey(1500)).toBe("1500-1599");
    expect(ratingBucketKey(1599)).toBe("1500-1599");
    expect(ratingBucketKey(1600)).toBe("1600-plus");
    expect(ratingBucketKey(999_999)).toBe("1600-plus");
    expect(() => ratingBucketKey(Number.NaN)).toThrow(RangeError);
    expect(RATING_BUCKET_DEFINITIONS).toHaveLength(8);
  });

  it("builds fixed buckets in order, fills missing counts with zero and sums players", () => {
    const empty = buildRankedDistribution("2026-12", []);
    expect(empty.season).toBe("2026-12");
    expect(empty.totalPlayers).toBe(0);
    expect(empty.buckets.map((bucket) => bucket.count)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(empty.buckets[0]).toMatchObject({ key: "under-1000", label: "Under 1000" });

    const built = buildRankedDistribution("2026-12", [
      { bucket: "1200-1299", count: 3 },
      { bucket: "1600-plus", count: 2 },
      { bucket: "under-1000", count: 1 },
    ]);
    expect(built.totalPlayers).toBe(6);
    const counts = Object.fromEntries(built.buckets.map((bucket) => [bucket.key, bucket.count]));
    expect(counts).toEqual({
      "under-1000": 1,
      "1000-1099": 0,
      "1100-1199": 0,
      "1200-1299": 3,
      "1300-1399": 0,
      "1400-1499": 0,
      "1500-1599": 0,
      "1600-plus": 2,
    });

    expect(() => buildRankedDistribution("2026-12", [{ bucket: "nope", count: 1 }])).toThrow(
      RangeError,
    );
    expect(() => buildRankedDistribution("2026-12", [{ bucket: "1200-1299", count: -1 }])).toThrow(
      RangeError,
    );
  });
});

describe("season selector options (#1102)", () => {
  it("lists the current UTC month and previous months, newest first", () => {
    expect(recentSeasonOptions("2026-01", null, 3)).toEqual(["2026-01", "2025-12", "2025-11"]);
    expect(recentSeasonOptions("2026-12", null, 2)).toEqual(["2026-12", "2026-11"]);
  });

  it("includes an explicitly selected season outside the window without duplicates", () => {
    expect(recentSeasonOptions("2026-12", "2024-05", 2)).toEqual(["2026-12", "2026-11", "2024-05"]);
    expect(recentSeasonOptions("2026-12", "2026-11", 2)).toEqual(["2026-12", "2026-11"]);
  });

  it("validates seasons and count", () => {
    expect(() => recentSeasonOptions("2026-13", null, 2)).toThrow(RangeError);
    expect(() => recentSeasonOptions("2026-12", "bad", 2)).toThrow(RangeError);
    expect(() => recentSeasonOptions("2026-12", null, 0)).toThrow(RangeError);
    expect(recentSeasonOptions("0001-01", null, 3)).toEqual(["0001-01"]);
    expect(() => recentSeasonOptions("2026-12", "0000-01", 2)).toThrow(RangeError);
  });
});
