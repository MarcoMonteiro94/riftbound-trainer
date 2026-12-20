import { describe, expect, it } from "vitest";
import {
  LOW_SAMPLE_LABEL,
  NOT_ENOUGH_GAMES_LABEL,
  STATS_LOW_SAMPLE_THRESHOLD,
  STATS_MIN_DISTRIBUTION_GAMES,
  STATS_MIN_GLOBAL_SAMPLE,
  STATS_MIN_MATCHUP_SAMPLE,
  STATS_THRESHOLDS,
  globalWinRate,
  hasGlobalWinRateSample,
  isLowSample,
  lowSampleNotice,
  sampleNotice,
  withSampleThresholds,
} from "@/lib/stats";

describe("sample thresholds (#1047)", () => {
  it("exposes the documented thresholds in one place", () => {
    expect(STATS_MIN_GLOBAL_SAMPLE).toBe(20);
    expect(STATS_LOW_SAMPLE_THRESHOLD).toBe(5);
    expect(STATS_MIN_MATCHUP_SAMPLE).toBe(50);
    expect(STATS_MIN_DISTRIBUTION_GAMES).toBe(1);
    expect(STATS_THRESHOLDS).toEqual({
      globalWinRate: 20,
      lowSample: 5,
      matchup: 50,
      distribution: 1,
    });
  });

  it("requires n >= 20 for global win rates", () => {
    expect(hasGlobalWinRateSample(19)).toBe(false);
    expect(hasGlobalWinRateSample(20)).toBe(true);
    expect(globalWinRate(0, 0)).toBeNull();
    expect(globalWinRate(10, 19)).toBeNull();
    expect(globalWinRate(12, 20)).toBe(0.6);
    expect(globalWinRate(20, 20)).toBe(1);
    expect(() => globalWinRate(21, 20)).toThrow(RangeError);
    expect(() => hasGlobalWinRateSample(-1)).toThrow(RangeError);
  });

  it("flags n < 5 as low sample", () => {
    expect(isLowSample(0)).toBe(true);
    expect(isLowSample(1)).toBe(true);
    expect(isLowSample(4)).toBe(true);
    expect(isLowSample(5)).toBe(false);
    expect(isLowSample(20)).toBe(false);
    expect(() => isLowSample(1.5)).toThrow(RangeError);
    expect(() => isLowSample(-1)).toThrow(RangeError);
  });

  it("applies both thresholds to a totals row", () => {
    expect(withSampleThresholds({ games: 0, wins: 0, losses: 0 })).toEqual({
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      lowSample: true,
    });
    expect(withSampleThresholds({ games: 4, wins: 3, losses: 1 })).toEqual({
      games: 4,
      wins: 3,
      losses: 1,
      winRate: null,
      lowSample: true,
    });
    expect(withSampleThresholds({ games: 5, wins: 5, losses: 0 })).toEqual({
      games: 5,
      wins: 5,
      losses: 0,
      winRate: null,
      lowSample: false,
    });
    expect(withSampleThresholds({ games: 19, wins: 9, losses: 10 })).toEqual({
      games: 19,
      wins: 9,
      losses: 10,
      winRate: null,
      lowSample: false,
    });
    expect(withSampleThresholds({ games: 20, wins: 12, losses: 8 })).toEqual({
      games: 20,
      wins: 12,
      losses: 8,
      winRate: 0.6,
      lowSample: false,
    });
    expect(() => withSampleThresholds({ games: 10, wins: 4, losses: 4 })).toThrow(RangeError);
  });

  it("returns English sample notices", () => {
    expect(NOT_ENOUGH_GAMES_LABEL).toBe("Not enough games yet");
    expect(LOW_SAMPLE_LABEL).toBe("Low sample");
    expect(sampleNotice(0)).toBe("Not enough games yet");
    expect(sampleNotice(19)).toBe("Not enough games yet");
    expect(sampleNotice(20)).toBeNull();
    expect(lowSampleNotice(0)).toBe("Low sample");
    expect(lowSampleNotice(4)).toBe("Low sample");
    expect(lowSampleNotice(5)).toBeNull();
    expect(lowSampleNotice(20)).toBeNull();
    expect(() => sampleNotice(-1)).toThrow(RangeError);
  });
});
