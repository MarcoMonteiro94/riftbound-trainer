import { describe, expect, it } from "vitest";
import { unitStackKey, unitStacks } from "@/components/table/unit-stack";
import { projectedPreview } from "@/lib/sim/client/fixtures/table-previews";
import { buildTableView } from "@/lib/sim/client";

describe("unitStacks (#683)", () => {
  it("piles a run of identical units onto its first card in a crowded row", () => {
    const s = unitStacks(["g", "s", "r", "r", "r", "r", "r"]);
    expect(s.piled).toEqual([false, false, false, true, true, true, true]);
    expect(s.count).toEqual([0, 0, 0, 0, 0, 0, 5]);
    // Two edges show behind the top card; the rest add no width.
    expect(s.deep).toEqual([false, false, false, false, false, true, true]);
  });

  it("leaves a row of fewer than 4 cards alone", () => {
    expect(unitStacks(["r", "r", "r"]).piled).toEqual([false, false, false]);
  });

  it("never piles a card without a key", () => {
    const s = unitStacks(["a", null, null, "a", "a"]);
    expect(s.piled).toEqual([false, false, false, false, true]);
    expect(s.count).toEqual([0, 0, 0, 0, 2]);
  });

  it("is off when the row is interactive", () => {
    expect(unitStacks(["r", "r", "r", "r"], false).piled).toEqual([false, false, false, false]);
  });
});

describe("unitStackKey", () => {
  it("is shared by the 5 ready Recruits of the recruit-swarm preview and by nothing else", () => {
    const { state, defs, viewer } = projectedPreview("recruit-swarm");
    const view = buildTableView(state, defs, viewer);
    const units = view.battlefields[1]!.opponentUnits;
    const keys = units.map(unitStackKey);
    const recruits = units.filter((u) => u.name === "Recruit");
    expect(recruits).toHaveLength(5);
    expect(new Set(recruits.map(unitStackKey)).size).toBe(1);
    expect(keys.filter((k) => k === unitStackKey(recruits[0]!))).toHaveLength(5);
  });
});
