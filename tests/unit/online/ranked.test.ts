import { describe, expect, it } from "vitest";
import {
  BASE_RATING,
  K_ESTABLISHED,
  K_PROVISIONAL,
  MIN_RATING,
  PROVISIONAL_GAMES,
  applyRankedOutcome,
  compareRankedProfiles,
  expectedScore,
  freshRankedProfile,
  isValidAccountId,
  kFactorFor,
  rankedProfileView,
  ratingAfter,
  seasonFor,
  type RankedProfile,
} from "@/lib/sim/online";

describe("Ranked Elo model (#1008)", () => {
  it("documents the constants: base 1200, floor 100, K=32/16, provisional 10 games", () => {
    expect(BASE_RATING).toBe(1200);
    expect(MIN_RATING).toBe(100);
    expect(PROVISIONAL_GAMES).toBe(10);
    expect(K_PROVISIONAL).toBe(32);
    expect(K_ESTABLISHED).toBe(16);
    expect(kFactorFor(0)).toBe(32);
    expect(kFactorFor(9)).toBe(32);
    expect(kFactorFor(10)).toBe(16);
    expect(kFactorFor(100)).toBe(16);
  });

  it("uses the standard expected score (equal ratings = 0.5, 400 points = ~0.909)", () => {
    expect(expectedScore(1200, 1200)).toBeCloseTo(0.5, 12);
    expect(expectedScore(1600, 1200)).toBeCloseTo(1 / (1 + 10 ** -1), 12);
    expect(expectedScore(1200, 1600)).toBeCloseTo(1 / (1 + 10 ** 1), 12);
    expect(expectedScore(1200, 1600) + expectedScore(1600, 1200)).toBeCloseTo(1, 12);
  });

  it("rounds to the nearest integer and gives +16/-16 for two 1200 players", () => {
    const win = ratingAfter({ rating: 1200, opponentRating: 1200, score: 1, gamesPlayed: 0 });
    const loss = ratingAfter({ rating: 1200, opponentRating: 1200, score: 0, gamesPlayed: 0 });
    expect(win).toBe(1216);
    expect(loss).toBe(1184);
    expect(Number.isInteger(win)).toBe(true);
    // Rounding is Math.round, not floor/ceil.
    const near = ratingAfter({ rating: 1201, opponentRating: 1200, score: 0, gamesPlayed: 0 });
    expect(near).toBe(Math.round(1201 + 32 * (0 - expectedScore(1201, 1200))));
  });

  it("applies the smaller K after the provisional games", () => {
    const before = ratingAfter({ rating: 1400, opponentRating: 1200, score: 1, gamesPlayed: 9 });
    const after = ratingAfter({ rating: 1400, opponentRating: 1200, score: 1, gamesPlayed: 10 });
    expect(before - 1400).toBeGreaterThan(after - 1400);
    expect(after - 1400).toBe(Math.round(16 * (1 - expectedScore(1400, 1200))));
  });

  it("never drops below the rating floor", () => {
    expect(ratingAfter({ rating: 100, opponentRating: 100, score: 0, gamesPlayed: 0 })).toBe(100);
    expect(ratingAfter({ rating: 105, opponentRating: 100, score: 0, gamesPlayed: 0 })).toBe(100);
  });

  it("updates both profiles, win/loss counts and peak rating", () => {
    const p1 = freshRankedProfile("acct-1", "2026-12");
    const p2 = freshRankedProfile("acct-2", "2026-12");
    const { p1: winner, p2: loser } = applyRankedOutcome(p1, p2, "p1");
    expect(winner).toEqual({
      accountId: "acct-1",
      season: "2026-12",
      rating: 1216,
      peakRating: 1216,
      games: 1,
      wins: 1,
      losses: 0,
    });
    expect(loser).toEqual({
      accountId: "acct-2",
      season: "2026-12",
      rating: 1184,
      peakRating: 1200,
      games: 1,
      wins: 0,
      losses: 1,
    });
    // Peaks are kept when a player later loses rating.
    const high: RankedProfile = {
      ...winner,
      rating: 1300,
      peakRating: 1350,
      games: 5,
      wins: 4,
      losses: 1,
    };
    const next = applyRankedOutcome(high, loser, "p2");
    expect(next.p1.rating).toBeLessThan(1300);
    expect(next.p1.peakRating).toBe(1350);
    expect(next.p2.wins).toBe(1);
    expect(next.p2.losses).toBe(1);
  });

  it("maps timestamps to the UTC month season (YYYY-MM)", () => {
    expect(seasonFor(Date.UTC(2026, 11, 1, 0, 0, 0))).toBe("2026-12");
    expect(seasonFor(Date.UTC(2026, 11, 31, 23, 59, 59, 999))).toBe("2026-12");
    expect(seasonFor(Date.UTC(2027, 0, 1, 0, 0, 0, 0))).toBe("2027-01");
    expect(() => seasonFor(Number.NaN)).toThrow(RangeError);
  });

  it("exposes the public view without the account id", () => {
    const profile = { ...freshRankedProfile("acct-secret", "2026-12"), rating: 1234 };
    const view = rankedProfileView(profile);
    expect(view).toEqual({
      season: "2026-12",
      rating: 1234,
      peakRating: 1200,
      games: 0,
      wins: 0,
      losses: 0,
    });
    expect(view).not.toHaveProperty("accountId");
    expect(JSON.stringify(view)).not.toContain("acct-secret");
  });

  it("orders the leaderboard by rating, games, then account id", () => {
    const base = freshRankedProfile("a", "2026-12");
    const profiles: RankedProfile[] = [
      { ...base, accountId: "c", rating: 1300, games: 2 },
      { ...base, accountId: "b", rating: 1300, games: 5 },
      { ...base, accountId: "a", rating: 1300, games: 5 },
      { ...base, accountId: "d", rating: 1400, games: 1 },
    ];
    expect([...profiles].sort(compareRankedProfiles).map((p) => p.accountId)).toEqual([
      "d",
      "a",
      "b",
      "c",
    ]);
  });

  it("accepts safe account ids (UUIDs included) and rejects empty/overlong values", () => {
    expect(isValidAccountId("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isValidAccountId("acct_1")).toBe(true);
    expect(isValidAccountId("")).toBe(false);
    expect(isValidAccountId("a b")).toBe(false);
    expect(isValidAccountId("x".repeat(129))).toBe(false);
  });
});
