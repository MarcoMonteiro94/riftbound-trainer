import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  DEFAULT_STATS_PERIOD,
  STATS_PERIOD_ERROR,
  STATS_SEASON_ERROR,
  defaultSeason,
  isInPeriod,
  isValidSeason,
  parsePeriodQueryParams,
  periodRange,
  seasonEndMs,
  seasonFor,
  seasonStartMs,
} from "@/lib/stats";

const DEC_31_LAST_MS = Date.UTC(2026, 11, 31, 23, 59, 59, 999);
const JAN_1_FIRST_MS = Date.UTC(2027, 0, 1, 0, 0, 0, 0);

describe("UTC season rollover (#1047)", () => {
  it("keeps the old month until the last UTC millisecond and flips at 00:00 UTC", () => {
    expect(seasonFor(DEC_31_LAST_MS)).toBe("2026-12");
    expect(seasonFor(JAN_1_FIRST_MS)).toBe("2027-01");
    expect(defaultSeason(DEC_31_LAST_MS)).toBe("2026-12");
    expect(defaultSeason(JAN_1_FIRST_MS)).toBe("2027-01");
    expect(DEC_31_LAST_MS + 1).toBe(JAN_1_FIRST_MS);
  });

  it("resolves month and year boundaries independently of local time", () => {
    expect(seasonFor(Date.UTC(2027, 2, 1, 0, 0, 0, 0))).toBe("2027-03");
    expect(seasonFor(Date.UTC(2027, 2, 1, 0, 0, 0, 0) - 1)).toBe("2027-02");
    expect(() => seasonFor(Number.NaN)).toThrow(RangeError);
  });

  it("validates YYYY-MM seasons", () => {
    expect(isValidSeason("2026-12")).toBe(true);
    expect(isValidSeason("2027-01")).toBe(true);
    expect(isValidSeason("0001-01")).toBe(true);
    expect(isValidSeason("9999-12")).toBe(true);
    for (const invalid of [
      "0000-01",
      "0000-12",
      "2026-00",
      "2026-13",
      "2026-1",
      "26-12",
      "2026-12-01",
      " 2026-12",
      "2026-12 ",
      "",
      "abcd-ef",
    ]) {
      expect(isValidSeason(invalid)).toBe(false);
    }
  });

  it("builds inclusive UTC month bounds across year rollover and leap years", () => {
    expect(seasonStartMs("2026-12")).toBe(Date.UTC(2026, 11, 1, 0, 0, 0, 0));
    expect(seasonEndMs("2026-12")).toBe(DEC_31_LAST_MS);
    expect(seasonStartMs("2027-01")).toBe(JAN_1_FIRST_MS);
    expect(seasonEndMs("2027-01")).toBe(Date.UTC(2027, 1, 1, 0, 0, 0, 0) - 1);
    expect(seasonEndMs("2028-02")).toBe(Date.UTC(2028, 2, 1, 0, 0, 0, 0) - 1);
    expect(new Date(seasonStartMs("0001-01")).toISOString()).toBe("0001-01-01T00:00:00.000Z");
    expect(new Date(seasonEndMs("9999-12")).toISOString()).toBe("9999-12-31T23:59:59.999Z");
    expect(() => seasonStartMs("2026-13")).toThrow(STATS_SEASON_ERROR);
    expect(() => seasonStartMs("0000-01")).toThrow(STATS_SEASON_ERROR);
    expect(() => seasonEndMs("2026-1")).toThrow(STATS_SEASON_ERROR);
  });
});

describe("period → UTC interval (#1047)", () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0, 0);

  it("covers 7d and 30d rolling UTC windows with inclusive bounds", () => {
    const week = periodRange({ period: "7d", now });
    expect(week).toEqual({
      period: "7d",
      season: null,
      startMs: now - 7 * DAY_MS,
      endMs: now,
    });
    expect(isInPeriod(week.startMs!, week)).toBe(true);
    expect(isInPeriod(week.startMs! - 1, week)).toBe(false);
    expect(isInPeriod(week.endMs!, week)).toBe(true);
    expect(isInPeriod(week.endMs! + 1, week)).toBe(false);

    const month = periodRange({ period: "30d", now });
    expect(month.startMs).toBe(now - 30 * DAY_MS);
    expect(month.endMs).toBe(now);
    expect(isInPeriod(month.startMs! - 1, month)).toBe(false);
    expect(isInPeriod(month.startMs!, month)).toBe(true);
  });

  it("resolves the season period from an explicit season or the current UTC month", () => {
    const explicit = periodRange({ period: "season", season: "2026-12", now });
    expect(explicit).toEqual({
      period: "season",
      season: "2026-12",
      startMs: Date.UTC(2026, 11, 1, 0, 0, 0, 0),
      endMs: DEC_31_LAST_MS,
    });
    const defaulted = periodRange({ period: "season", now });
    expect(defaulted.season).toBe("2026-12");
    expect(periodRange({ period: "season", now: JAN_1_FIRST_MS }).season).toBe("2027-01");
    expect(isInPeriod(DEC_31_LAST_MS, defaulted)).toBe(true);
    expect(isInPeriod(JAN_1_FIRST_MS, defaulted)).toBe(false);
  });

  it("ignores season for non-season periods but still validates it", () => {
    expect(periodRange({ period: "7d", season: "2026-12", now }).season).toBeNull();
    expect(periodRange({ period: "all", season: "2026-12", now })).toEqual({
      period: "all",
      season: null,
      startMs: null,
      endMs: null,
    });
    expect(() => periodRange({ period: "7d", season: "2026-13", now })).toThrow(STATS_SEASON_ERROR);
    expect(() => periodRange({ period: "7d", now: Number.NaN })).toThrow(RangeError);
  });

  it("returns an unbounded range for all", () => {
    const all = periodRange({ period: "all", now });
    expect(all.startMs).toBeNull();
    expect(all.endMs).toBeNull();
    expect(isInPeriod(0, all)).toBe(true);
    expect(isInPeriod(Number.MAX_SAFE_INTEGER, all)).toBe(true);
    expect(() => isInPeriod(Number.NaN, all)).toThrow(RangeError);
  });

  it("rejects an unknown period with an English message", () => {
    expect(() => periodRange({ period: "year" as never, now })).toThrow(STATS_PERIOD_ERROR);
  });
});

describe("parsePeriodQueryParams (#1047)", () => {
  const fixedNow = Date.UTC(2026, 11, 20, 12, 0, 0, 0);

  it("defaults to all with no query params and ignores unrelated params", () => {
    expect(DEFAULT_STATS_PERIOD).toBe("all");
    expect(parsePeriodQueryParams(new URLSearchParams(), fixedNow)).toEqual({
      ok: true,
      value: { period: "all", season: null, startMs: null, endMs: null },
    });
    expect(
      parsePeriodQueryParams(
        new URLSearchParams("accountId=11111111-1111-4111-8111-111111111111"),
        fixedNow,
      ),
    ).toEqual({
      ok: true,
      value: { period: "all", season: null, startMs: null, endMs: null },
    });
  });

  it("accepts each period and resolves the default/explicit season", () => {
    expect(parsePeriodQueryParams(new URLSearchParams("period=7d"), fixedNow)).toMatchObject({
      ok: true,
      value: { period: "7d", season: null, startMs: fixedNow - 7 * DAY_MS, endMs: fixedNow },
    });
    expect(parsePeriodQueryParams(new URLSearchParams("period=30d"), fixedNow)).toMatchObject({
      ok: true,
      value: { period: "30d", season: null, startMs: fixedNow - 30 * DAY_MS, endMs: fixedNow },
    });
    expect(parsePeriodQueryParams(new URLSearchParams("period=season"), fixedNow)).toEqual({
      ok: true,
      value: {
        period: "season",
        season: "2026-12",
        startMs: Date.UTC(2026, 11, 1),
        endMs: DEC_31_LAST_MS,
      },
    });
    expect(
      parsePeriodQueryParams(new URLSearchParams("period=season&season=2027-01"), fixedNow),
    ).toEqual({
      ok: true,
      value: {
        period: "season",
        season: "2027-01",
        startMs: JAN_1_FIRST_MS,
        endMs: Date.UTC(2027, 1, 1) - 1,
      },
    });
    expect(
      parsePeriodQueryParams(new URLSearchParams("period=season"), JAN_1_FIRST_MS),
    ).toMatchObject({ ok: true, value: { season: "2027-01" } });
    for (const season of ["0001-01", "9999-12"]) {
      const boundary = parsePeriodQueryParams(
        new URLSearchParams({ period: "season", season }),
        fixedNow,
      );
      expect(boundary.ok).toBe(true);
      if (boundary.ok) {
        expect(boundary.value.season).toBe(season);
        expect(Number.isFinite(boundary.value.startMs)).toBe(true);
        expect(Number.isFinite(boundary.value.endMs)).toBe(true);
      }
    }
  });

  it("returns field-level English errors for invalid period and season", () => {
    for (const period of ["", "7", "week", "SEASON", " 7d"]) {
      const parsed = parsePeriodQueryParams(new URLSearchParams({ period }), fixedNow);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.field).toBe("period");
        expect(parsed.error).toBe(STATS_PERIOD_ERROR);
      }
    }
    for (const season of ["", "0000-01", "2026-13", "2026-1", "2026-12-01", "2026-12x"]) {
      const parsed = parsePeriodQueryParams(
        new URLSearchParams({ period: "season", season }),
        fixedNow,
      );
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.field).toBe("season");
        expect(parsed.error).toBe(STATS_SEASON_ERROR);
      }
    }
    const ignoredPeriodSeason = parsePeriodQueryParams(
      new URLSearchParams({ period: "7d", season: "2026-13" }),
      fixedNow,
    );
    expect(ignoredPeriodSeason.ok).toBe(false);
    if (!ignoredPeriodSeason.ok) expect(ignoredPeriodSeason.field).toBe("season");
  });
});
