import { describe, expect, it } from "vitest";
import {
  emptyTotals,
  outcomeForAccount,
  streak,
  streakForAccount,
  summarizeAccountMatches,
  summarizeTotals,
  winRate,
  type StreakMatch,
} from "@/lib/stats";
import { ALICE, BOB, CAROL, GAREN_DECK, match } from "./fixtures";

describe("winRate / summarizeTotals (#1047)", () => {
  it("returns null with zero games and never divides by zero", () => {
    expect(winRate(0, 0)).toBeNull();
    expect(summarizeTotals([])).toEqual({ games: 0, wins: 0, losses: 0, winRate: null });
    expect(emptyTotals()).toEqual({ games: 0, wins: 0, losses: 0, winRate: null });
  });

  it("computes rates for wins, losses and mixed results", () => {
    expect(winRate(0, 1)).toBe(0);
    expect(winRate(1, 1)).toBe(1);
    expect(winRate(1, 2)).toBe(0.5);
    expect(winRate(1, 3)).toBeCloseTo(1 / 3, 10);
    expect(summarizeTotals(["win", "loss", "win", "win"])).toEqual({
      games: 4,
      wins: 3,
      losses: 1,
      winRate: 0.75,
    });
    expect(summarizeTotals(["loss", "loss"])).toEqual({
      games: 2,
      wins: 0,
      losses: 2,
      winRate: 0,
    });
  });

  it("rejects impossible counts and unknown outcomes", () => {
    expect(() => winRate(-1, 1)).toThrow(RangeError);
    expect(() => winRate(2, 1)).toThrow(RangeError);
    expect(() => winRate(0, -1)).toThrow(RangeError);
    expect(() => winRate(0.5, 1)).toThrow(RangeError);
    expect(() => winRate(0, Number.NaN)).toThrow(RangeError);
    expect(() => summarizeTotals(["win", "draw" as never])).toThrow(RangeError);
  });
});

describe("account perspective and summaries (#1047)", () => {
  it("maps p1, p2 and non-participants from the account point of view", () => {
    const p1Win = match({ matchId: "m1" });
    const p2Win = match({
      matchId: "m2",
      winnerSeat: "p2",
      winnerAccountId: BOB,
      p1Deck: GAREN_DECK,
    });

    expect(outcomeForAccount(p1Win, ALICE)).toEqual({
      matchId: "m1",
      finishedAt: 4_000,
      result: "win",
      ownDeck: p1Win.p1Deck,
      opponentDeck: p1Win.p2Deck,
    });
    expect(outcomeForAccount(p2Win, BOB)).toEqual({
      matchId: "m2",
      finishedAt: 4_000,
      result: "win",
      ownDeck: p2Win.p2Deck,
      opponentDeck: p2Win.p1Deck,
    });
    expect(outcomeForAccount(p2Win, ALICE)).toEqual({
      matchId: "m2",
      finishedAt: 4_000,
      result: "loss",
      ownDeck: p2Win.p1Deck,
      opponentDeck: p2Win.p2Deck,
    });
    expect(outcomeForAccount(p1Win, CAROL)).toBeNull();
    expect(() => outcomeForAccount(p1Win, "  ")).toThrow(RangeError);
  });

  it("summarizes an account's W-L overall and by mode, ignoring other accounts", () => {
    const records = [
      match({ matchId: "m1", mode: "casual", finishedAt: 1_000 }),
      match({ matchId: "m2", mode: "ranked", finishedAt: 2_000 }),
      match({
        matchId: "m3",
        mode: "ranked",
        finishedAt: 3_000,
        winnerSeat: "p2",
        winnerAccountId: BOB,
      }),
      match({
        matchId: "m4",
        mode: "casual",
        finishedAt: 4_000,
        p1AccountId: BOB,
        p2AccountId: CAROL,
        winnerAccountId: BOB,
      }),
    ];
    expect(summarizeAccountMatches(records, ALICE)).toEqual({
      games: 3,
      wins: 2,
      losses: 1,
      winRate: 2 / 3,
      byMode: {
        casual: { games: 1, wins: 1, losses: 0, winRate: 1 },
        ranked: { games: 2, wins: 1, losses: 1, winRate: 0.5 },
      },
    });
    expect(summarizeAccountMatches([], ALICE)).toEqual({
      games: 0,
      wins: 0,
      losses: 0,
      winRate: null,
      byMode: {
        casual: { games: 0, wins: 0, losses: 0, winRate: null },
        ranked: { games: 0, wins: 0, losses: 0, winRate: null },
      },
    });
    expect(summarizeAccountMatches(records, CAROL)).toEqual({
      games: 1,
      wins: 0,
      losses: 1,
      winRate: 0,
      byMode: {
        casual: { games: 1, wins: 0, losses: 1, winRate: 0 },
        ranked: { games: 0, wins: 0, losses: 0, winRate: null },
      },
    });
  });
});

describe("streak (#1047)", () => {
  const entry = (matchId: string, finishedAt: number, result: "win" | "loss"): StreakMatch => ({
    matchId,
    finishedAt,
    result,
  });

  it("returns null with no matches and counts the newest run", () => {
    expect(streak([])).toBeNull();
    expect(
      streak([entry("m1", 100, "win"), entry("m2", 200, "win"), entry("m3", 300, "win")]),
    ).toEqual({ kind: "win", length: 3 });
    expect(streak([entry("m1", 100, "loss"), entry("m2", 200, "loss")])).toEqual({
      kind: "loss",
      length: 2,
    });
    expect(
      streak([
        entry("m1", 100, "win"),
        entry("m2", 200, "loss"),
        entry("m3", 300, "loss"),
        entry("m4", 400, "win"),
      ]),
    ).toEqual({ kind: "win", length: 1 });
  });

  it("sorts by finished_at desc regardless of input order without mutating it", () => {
    const input = [
      entry("old", 100, "loss"),
      entry("middle", 200, "win"),
      entry("newest", 300, "win"),
    ];
    const snapshot = input.map((item) => ({ ...item }));
    expect(streak(input)).toEqual({ kind: "win", length: 2 });
    expect(input).toEqual(snapshot);
  });

  it("breaks timestamp ties deterministically by match_id desc", () => {
    // Same timestamp: "m3" sorts before "m2" (both loss) and "m1" (win).
    expect(
      streak([entry("m1", 500, "win"), entry("m2", 500, "loss"), entry("m3", 500, "loss")]),
    ).toEqual({ kind: "loss", length: 2 });
    expect(
      streak([entry("m3", 500, "win"), entry("m2", 500, "loss"), entry("m1", 500, "loss")]),
    ).toEqual({ kind: "win", length: 1 });
  });

  it("derives the current streak for one account", () => {
    const records = [
      match({ matchId: "m1", finishedAt: 1_000 }), // Alice win
      match({
        matchId: "m2",
        finishedAt: 2_000,
        winnerSeat: "p2",
        winnerAccountId: BOB, // Alice loss
      }),
      match({
        matchId: "m3",
        finishedAt: 3_000,
        p1AccountId: BOB,
        p2AccountId: CAROL,
        winnerAccountId: BOB,
      }), // unrelated
    ];
    expect(streakForAccount(records, ALICE)).toEqual({ kind: "loss", length: 1 });
    expect(streakForAccount(records, BOB)).toEqual({ kind: "win", length: 2 });
    expect(streakForAccount([], ALICE)).toBeNull();
  });
});
