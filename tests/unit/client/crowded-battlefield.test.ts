import { describe, expect, it } from "vitest";
import { assertConservation, projectState } from "@/lib/sim/engine";
import { buildTableView } from "@/lib/sim/client";
import {
  crowdedBattlefieldPreview,
  projectedPreview,
  TABLE_PREVIEW_IDS,
} from "@/lib/sim/client/fixtures/table-previews";

// #610: a preview with crowded battlefields, for the E2E that measures the portrait fan.
describe("crowded-battlefield preview", () => {
  it("is listed in /dev/table", () => {
    expect(TABLE_PREVIEW_IDS).toContain("crowded-battlefield");
  });

  it("only moves cards between zones (conservation holds, full and projected)", () => {
    const { state, viewer } = crowdedBattlefieldPreview();
    expect(() => assertConservation(state)).not.toThrow();
    expect(() => assertConservation(projectState(state, viewer))).not.toThrow();
  });

  it("puts 4 or more units on each battlefield, both sides and exhausted units included", () => {
    const { state, defs, viewer } = projectedPreview("crowded-battlefield");
    const [held, contested] = buildTableView(state, defs, viewer).battlefields;
    expect(held!.yourUnits.length + held!.opponentUnits.length).toBeGreaterThanOrEqual(5);
    expect(held!.yourUnits.some((unit) => unit.exhausted)).toBe(true);
    expect(contested!.opponentUnits.length).toBeGreaterThanOrEqual(4);
    expect(contested!.yourUnits.length).toBeGreaterThanOrEqual(3);
    expect(contested!.opponentUnits.filter((unit) => unit.exhausted).length).toBeGreaterThan(0);
    // Both Facedown Zones hold a card, so the fan has to keep clear of them too.
    expect(held!.facedown).not.toBeNull();
    expect(contested!.facedown).not.toBeNull();
  });
});
