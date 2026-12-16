import { describe, expect, it } from "vitest";
import { conditionSchema, effectOpSchema } from "@/lib/sim/scripts/schema";

describe("issue #342: DSL fields for the lot", () => {
  it("accepts the withinVictoryScore condition and rejects a negative distance", () => {
    expect(
      conditionSchema.safeParse({ kind: "withinVictoryScore", whose: "opponent", distance: 3 })
        .success,
    ).toBe(true);
    expect(
      conditionSchema.safeParse({ kind: "withinVictoryScore", whose: "you", distance: -1 }).success,
    ).toBe(false);
  });

  it("accepts additionalTrigger by keyword or event, never both or neither", () => {
    expect(
      effectOpSchema.safeParse({ kind: "additionalTrigger", keyword: "deathknell" }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({ kind: "additionalTrigger", event: "scored", method: "hold" })
        .success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "additionalTrigger",
        keyword: "deathknell",
        event: "scored",
      }).success,
    ).toBe(false);
    expect(effectOpSchema.safeParse({ kind: "additionalTrigger" }).success).toBe(false);
  });

  it("accepts bonusAdd with energy or power and requires at least one", () => {
    expect(
      effectOpSchema.safeParse({
        kind: "bonusAdd",
        source: { type: "gear", name: "Gold" },
        energy: 1,
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({
        kind: "bonusAdd",
        source: { type: "gear", name: "Gold" },
        power: ["A"],
      }).success,
    ).toBe(true);
    expect(
      effectOpSchema.safeParse({ kind: "bonusAdd", source: { type: "gear", name: "Gold" } })
        .success,
    ).toBe(false);
  });
});
