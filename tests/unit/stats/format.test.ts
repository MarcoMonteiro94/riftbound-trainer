import { describe, expect, it } from "vitest";
import {
  EMPTY_VALUE,
  STATS_PERIOD_ERROR,
  STATS_SEASON_ERROR,
  compareText,
  formatDuration,
  formatPeriodLabel,
  formatRecord,
  formatStreak,
  formatUtcDate,
  formatUtcDateTime,
  formatWinRate,
  isoUtc,
} from "@/lib/stats";

describe("formatting helpers (#1047)", () => {
  it("formats win rates with an em dash for empty and integer percentages", () => {
    expect(EMPTY_VALUE).toBe("—");
    expect(formatWinRate(null)).toBe("—");
    expect(formatWinRate(0)).toBe("0%");
    expect(formatWinRate(0.5)).toBe("50%");
    expect(formatWinRate(2 / 3)).toBe("67%");
    expect(formatWinRate(1)).toBe("100%");
    expect(() => formatWinRate(-0.1)).toThrow(RangeError);
    expect(() => formatWinRate(1.1)).toThrow(RangeError);
    expect(() => formatWinRate(Number.NaN)).toThrow(RangeError);
  });

  it("formats W-L records and hides the rate with zero games", () => {
    expect(formatRecord({ games: 0, wins: 0, losses: 0 })).toBe("—");
    expect(formatRecord({ games: 20, wins: 12, losses: 8 })).toBe("12–8 · 60%");
    expect(formatRecord({ games: 1, wins: 0, losses: 1 })).toBe("0–1 · 0%");
    expect(() => formatRecord({ games: 2, wins: 2, losses: 1 })).toThrow(RangeError);
    expect(() => formatRecord({ games: 2, wins: -1, losses: 3 })).toThrow(RangeError);
  });

  it("formats streaks and hides the empty one", () => {
    expect(formatStreak(null)).toBeNull();
    expect(formatStreak({ kind: "win", length: 3 })).toBe("3-win streak");
    expect(formatStreak({ kind: "loss", length: 2 })).toBe("2-loss streak");
    expect(() => formatStreak({ kind: "win", length: 0 })).toThrow(RangeError);
    expect(() => formatStreak({ kind: "draw" as never, length: 1 })).toThrow(RangeError);
  });

  it("formats durations compactly", () => {
    expect(formatDuration(0)).toBe("0s");
    expect(formatDuration(999)).toBe("0s");
    expect(formatDuration(42_000)).toBe("42s");
    expect(formatDuration(59_999)).toBe("59s");
    expect(formatDuration(60_000)).toBe("1m 00s");
    expect(formatDuration(245_000)).toBe("4m 05s");
    expect(formatDuration(3_661_000)).toBe("1h 01m");
    expect(() => formatDuration(-1)).toThrow(RangeError);
    expect(() => formatDuration(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("formats dates in UTC across the year boundary", () => {
    const dec = Date.UTC(2026, 11, 31, 23, 59, 0);
    const jan = Date.UTC(2027, 0, 1, 0, 0, 0);
    expect(isoUtc(jan)).toBe("2027-01-01T00:00:00.000Z");
    expect(formatUtcDate(dec)).toBe("2026-12-31");
    expect(formatUtcDate(jan)).toBe("2027-01-01");
    expect(formatUtcDateTime(dec)).toBe("2026-12-31 23:59 UTC");
    expect(formatUtcDateTime(jan)).toBe("2027-01-01 00:00 UTC");
    expect(() => isoUtc(Number.NaN)).toThrow(RangeError);
  });

  it("labels periods explicitly in UTC", () => {
    expect(formatPeriodLabel("7d")).toBe("Last 7 days (UTC)");
    expect(formatPeriodLabel("30d")).toBe("Last 30 days (UTC)");
    expect(formatPeriodLabel("all")).toBe("All time (UTC)");
    expect(formatPeriodLabel("season", "2026-12")).toBe("December 2026 (UTC)");
    expect(formatPeriodLabel("season", "2027-01")).toBe("January 2027 (UTC)");
    expect(formatPeriodLabel("season", "0001-01")).toBe("January 0001 (UTC)");
    expect(formatPeriodLabel("season", "0099-12")).toBe("December 0099 (UTC)");
    expect(() => formatPeriodLabel("season", null)).toThrow(STATS_SEASON_ERROR);
    expect(() => formatPeriodLabel("season", "2026-13")).toThrow(STATS_SEASON_ERROR);
    expect(() => formatPeriodLabel("season", "0000-01")).toThrow(STATS_SEASON_ERROR);
    expect(() => formatPeriodLabel("week" as never)).toThrow(STATS_PERIOD_ERROR);
  });

  it("orders text by code units deterministically", () => {
    const values = ["b", "A", "a", "B", "á", "10", "2"];
    expect([...values].sort(compareText)).toEqual(["10", "2", "A", "B", "a", "b", "á"]);
    expect(compareText("a", "a")).toBe(0);
    expect(compareText("a", "b")).toBeLessThan(0);
    expect(compareText("b", "a")).toBeGreaterThan(0);
  });
});
