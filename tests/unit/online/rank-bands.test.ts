import { describe, expect, it } from "vitest";
import { RANK_TIERS, rankChange, rankFor } from "@/lib/sim/online";

describe("Ranked rank bands (#1178)", () => {
  it("lists the official bands in order with Silver at 1500 and Master at 2000", () => {
    expect(RANK_TIERS.map((tier) => tier.name)).toEqual([
      "Rookie",
      "Iron",
      "Bronze",
      "Silver",
      "Gold",
      "Platinum",
      "Emerald",
      "Diamond",
      "Master",
    ]);
    expect(RANK_TIERS.map((tier) => tier.min)).toEqual([
      0, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000,
    ]);
  });

  it.each([
    [1299, "Rookie", "iron", 99, 1],
    [1300, "Iron", "bronze", 0, 100],
    [1399, "Iron", "bronze", 99, 1],
    [1400, "Bronze", "silver", 0, 100],
    [1499, "Bronze", "silver", 99, 1],
    [1500, "Silver", "gold", 0, 100],
    [1599, "Silver", "gold", 99, 1],
    [1600, "Gold", "platinum", 0, 100],
    [1699, "Gold", "platinum", 99, 1],
    [1700, "Platinum", "emerald", 0, 100],
    [1799, "Platinum", "emerald", 99, 1],
    [1800, "Emerald", "diamond", 0, 100],
    [1899, "Emerald", "diamond", 99, 1],
    [1900, "Diamond", "master", 0, 100],
    [1999, "Diamond", "master", 99, 1],
    [2000, "Master", null, 100, null],
  ] as const)(
    "%i points is %s with the next band and progress",
    (points, tierName, nextId, progress, pointsToNext) => {
      const rank = rankFor(points);
      expect(rank.tier.name).toBe(tierName);
      expect(rank.next?.id ?? null).toBe(nextId);
      expect(Math.round(rank.progress * 100)).toBe(progress);
      expect(rank.pointsToNext).toBe(pointsToNext);
    },
  );

  it("keeps Master at the top without a next band", () => {
    const master = rankFor(2500);
    expect(master.tier.id).toBe("master");
    expect(master.next).toBeNull();
    expect(master.pointsToNext).toBeNull();
    expect(master.progress).toBe(1);
  });

  it("derives promotions and demotions crossing a band edge", () => {
    const promoted = rankChange(1499, 1515);
    expect(promoted.direction).toBe("promoted");
    expect(promoted.delta).toBe(16);
    expect(promoted.from.tier.id).toBe("bronze");
    expect(promoted.to.tier.id).toBe("silver");

    const demoted = rankChange(1505, 1489);
    expect(demoted.direction).toBe("demoted");
    expect(demoted.delta).toBe(-16);
    expect(demoted.from.tier.id).toBe("silver");
    expect(demoted.to.tier.id).toBe("bronze");

    const unchanged = rankChange(1500, 1516);
    expect(unchanged.direction).toBe("unchanged");
    expect(unchanged.delta).toBe(16);
    expect(unchanged.from.tier.id).toBe("silver");
    expect(unchanged.to.tier.id).toBe("silver");
  });

  it("normalizes non-finite, negative and fractional points conservatively", () => {
    expect(rankFor(Number.NaN).tier.id).toBe("rookie");
    expect(rankFor(Number.POSITIVE_INFINITY).tier.id).toBe("rookie");
    expect(rankFor(-50).tier.id).toBe("rookie");
    expect(rankFor(-50).progress).toBe(0);
    expect(rankFor(1500.9).tier.id).toBe("silver");
  });
});
