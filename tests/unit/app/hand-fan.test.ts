import { describe, expect, it } from "vitest";
import { fanSlots } from "@/components/table/hand-fan";

describe("hand fan geometry (§5)", () => {
  it("rotates one degree per card from the center and drops the ends up to 8px", () => {
    const slots = fanSlots(11);
    expect(slots).toHaveLength(11);
    expect(slots.map((slot) => slot.angle)).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]);
    expect(slots[0]!.drop).toBe(8);
    expect(slots[5]!.drop).toBe(0);
    expect(slots[10]!.drop).toBe(8);
    expect(slots[0]!.drop).toBe(slots[10]!.drop);
  });

  it("uses half-degree rotations for an even count", () => {
    const slots = fanSlots(6);
    expect(slots.map((slot) => slot.angle)).toEqual([-2.5, -1.5, -0.5, 0.5, 1.5, 2.5]);
    expect(slots[0]!.drop).toBeCloseTo(6.3, 1);
    expect(slots[0]!.drop).toBe(slots[5]!.drop);
  });

  it("keeps a single card flat and handles an empty fan", () => {
    expect(fanSlots(1)).toEqual([{ angle: 0, drop: 0 }]);
    expect(fanSlots(0)).toEqual([]);
  });
});
