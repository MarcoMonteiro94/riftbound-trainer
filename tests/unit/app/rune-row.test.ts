import { describe, expect, it } from "vitest";
import { runeRowLayout } from "@/components/table/rune-row";

const W = 58;
const H = 81;
const row = (available: number, pattern: string) =>
  runeRowLayout({
    available,
    cardWidth: W,
    cardHeight: H,
    gap: 4,
    exhausted: [...pattern].map((c) => c === "E"),
  });

describe("runeRowLayout", () => {
  it("is empty without runes", () => {
    expect(row(200, "")).toEqual({ offsets: [], widths: [], visible: [], step: null, width: 0 });
  });

  it("lays runes side by side with the gap while they fit", () => {
    const layout = row(400, "RER");
    expect(layout.step).toBeNull();
    expect(layout.widths).toEqual([W, H, W]);
    expect(layout.offsets).toEqual([0, W + 4, W + 4 + H + 4]);
    expect(layout.visible).toEqual([W, H, W]);
    expect(layout.width).toBe(W + H + W + 8);
  });

  it("overlaps with one regular step once the row is full, never past it", () => {
    const layout = row(160, "RRRR");
    expect(layout.step).not.toBeNull();
    const steps = layout.offsets.slice(1).map((at, i) => at - layout.offsets[i]!);
    for (const step of steps) expect(step).toBeCloseTo(layout.step!);
    expect(layout.width).toBeCloseTo(160, 3);
  });

  it("keeps short natural steps and shrinks only the long ones to the shared step", () => {
    // The ready rune's 62px step is shorter than the shared one; the exhausted ones shrink.
    const layout = row(62 + 70 + 70 + W, "REER");
    const steps = layout.offsets.slice(1).map((at, i) => at - layout.offsets[i]!);
    expect(steps[0]).toBe(W + 4);
    expect(steps[1]).toBeCloseTo(layout.step!);
    expect(steps[2]).toBeCloseTo(layout.step!);
    expect(layout.step).toBeCloseTo(70, 3);
    expect(layout.width).toBeCloseTo(62 + 70 + 70 + W, 3);
  });

  it("fits every mix of 1 to 12 runes inside the row", () => {
    for (let count = 1; count <= 12; count++) {
      for (const pattern of ["R", "E", "RE", "ER"]) {
        const runes = pattern.repeat(12).slice(0, count);
        for (const available of [90, 140, 220]) {
          const layout = row(available, runes);
          const lastWidth = layout.widths[count - 1]!;
          const widest = Math.max(...layout.widths);
          layout.offsets.forEach((at, i) => {
            expect(at).toBeGreaterThanOrEqual(0);
            expect(at + layout.widths[i]!).toBeLessThanOrEqual(Math.max(available, widest) + 1e-6);
          });
          if (widest <= available) expect(layout.width).toBeLessThanOrEqual(available + 1e-6);
          expect(layout.visible[count - 1]).toBe(lastWidth);
        }
      }
    }
  });

  it("gives every covered rune the same visible strip", () => {
    const layout = row(150, "EEEEEEEE");
    const strips = layout.visible.slice(0, -1);
    for (const strip of strips) expect(strip).toBeCloseTo(strips[0]!);
    expect(layout.visible.at(-1)).toBe(H);
  });
});
