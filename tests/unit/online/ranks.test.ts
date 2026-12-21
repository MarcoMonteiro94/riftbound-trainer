import { describe, expect, it } from "vitest";
import { RANK_TIERS, rankChange, rankFor } from "@/lib/sim/online";

describe("Ranked rank bands (#1177/#1178)", () => {
  it("maps every boundary of the 100-point bands to its tier", () => {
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
    const cases: readonly [number, string][] = [
      [0, "Rookie"],
      [1299, "Rookie"],
      [1300, "Iron"],
      [1399, "Iron"],
      [1400, "Bronze"],
      [1499, "Bronze"],
      [1500, "Silver"],
      [1599, "Silver"],
      [1600, "Gold"],
      [1699, "Gold"],
      [1700, "Platinum"],
      [1799, "Platinum"],
      [1800, "Emerald"],
      [1899, "Emerald"],
      [1900, "Diamond"],
      [1999, "Diamond"],
      [2000, "Master"],
      [9000, "Master"],
    ];
    for (const [points, name] of cases) {
      expect(rankFor(points).tier.name, `${points}`).toBe(name);
    }
  });

  it("reports progress and points to the next tier, with Master at the top", () => {
    const silver = rankFor(1550);
    expect(silver.tier.id).toBe("silver");
    expect(silver.next?.id).toBe("gold");
    expect(silver.pointsToNext).toBe(50);
    expect(silver.progress).toBeCloseTo(0.5, 12);

    const rookie = rankFor(1216);
    expect(rookie.next?.id).toBe("iron");
    expect(rookie.pointsToNext).toBe(84);
    expect(rookie.progress).toBeCloseTo(0.16, 12);
    expect(rankFor(900).progress).toBe(0);

    const master = rankFor(2000);
    expect(master.next).toBeNull();
    expect(master.pointsToNext).toBeNull();
    expect(master.progress).toBe(1);
  });

  it("detects promotion, demotion and an unchanged tier", () => {
    const promoted = rankChange(1495, 1511);
    expect(promoted.direction).toBe("promoted");
    expect(promoted.delta).toBe(16);
    expect(promoted.from.tier.name).toBe("Bronze");
    expect(promoted.to.tier.name).toBe("Silver");

    const demoted = rankChange(1305, 1289);
    expect(demoted.direction).toBe("demoted");
    expect(demoted.delta).toBe(-16);
    expect(demoted.from.tier.name).toBe("Iron");
    expect(demoted.to.tier.name).toBe("Rookie");

    const same = rankChange(1200, 1216);
    expect(same.direction).toBe("unchanged");
    expect(same.delta).toBe(16);
  });

  it("handles non-finite or negative input conservatively", () => {
    expect(rankFor(Number.NaN).tier.id).toBe("rookie");
    expect(rankFor(-50).tier.id).toBe("rookie");
    expect(rankFor(-50).progress).toBe(0);
  });
});
