import { describe, expect, it } from "vitest";
import { nextInt, nextUint32, shuffle, type RngState } from "@/lib/sim/engine";

function draws(rng: RngState, count: number): number[] {
  const values: number[] = [];
  let current = rng;
  for (let i = 0; i < count; i++) {
    const draw = nextUint32(current);
    values.push(draw.value);
    current = draw.rng;
  }
  return values;
}

describe("rng", () => {
  it("produces the same sequence for the same seed", () => {
    expect(draws({ state: 1234 }, 20)).toEqual(draws({ state: 1234 }, 20));
  });

  it("produces a different sequence for a different seed", () => {
    expect(draws({ state: 1 }, 5)).not.toEqual(draws({ state: 2 }, 5));
  });

  it("returns uint32 values and never mutates the input state", () => {
    const rng = Object.freeze({ state: 99 });
    const draw = nextUint32(rng);
    expect(Number.isInteger(draw.value)).toBe(true);
    expect(draw.value).toBeGreaterThanOrEqual(0);
    expect(draw.value).toBeLessThan(2 ** 32);
    expect(rng).toEqual({ state: 99 });
    expect(draw.rng).not.toBe(rng);
  });

  it("nextInt stays in [0, max) and rejects a bad bound", () => {
    let rng: RngState = { state: 7 };
    for (let i = 0; i < 500; i++) {
      const draw = nextInt(rng, 6);
      expect(draw.value).toBeGreaterThanOrEqual(0);
      expect(draw.value).toBeLessThan(6);
      rng = draw.rng;
    }
    expect(() => nextInt(rng, 0)).toThrow(RangeError);
    expect(() => nextInt(rng, 1.5)).toThrow(RangeError);
  });

  describe("shuffle", () => {
    const items = Object.freeze(Array.from({ length: 30 }, (_, i) => i));

    it("returns a permutation of the input", () => {
      const result = shuffle({ state: 5 }, items);
      expect(result.items).toHaveLength(items.length);
      expect([...result.items].sort((a, b) => a - b)).toEqual([...items]);
      expect(result.items).not.toEqual([...items]);
    });

    it("is deterministic for a seed", () => {
      const a = shuffle({ state: 5 }, items);
      const b = shuffle({ state: 5 }, items);
      expect(a.items).toEqual(b.items);
      expect(a.rng).toEqual(b.rng);
      expect(shuffle({ state: 6 }, items).items).not.toEqual(a.items);
    });

    it("does not mutate the input array", () => {
      const input = [1, 2, 3, 4, 5, 6, 7, 8];
      const copy = [...input];
      const result = shuffle({ state: 3 }, input);
      expect(input).toEqual(copy);
      expect(result.items).not.toBe(input);
    });

    it("advances the rng", () => {
      const rng = { state: 5 };
      expect(shuffle(rng, items).rng).not.toEqual(rng);
      expect(shuffle(rng, []).rng).toEqual(rng);
    });
  });
});
