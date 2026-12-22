import { describe, expect, it } from "vitest";
import {
  RUNE_STACK_STEP,
  runeReach,
  runeRowLayout,
  runeSpreadReach,
} from "@/components/table/rune-row";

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
    expect(row(200, "")).toEqual({
      offsets: [],
      widths: [],
      visible: [],
      step: null,
      width: 0,
      stackedWith: [],
      stackCount: [],
    });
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

  it("keeps minStep when the row does not fit and reports the overflow width", () => {
    const layout = runeRowLayout({
      available: 206,
      cardWidth: 83,
      cardHeight: 115,
      gap: 4,
      exhausted: Array.from({ length: 12 }, () => false),
      minStep: 44,
    });
    expect(layout.step).toBeCloseTo(44, 3);
    expect(layout.width).toBeCloseTo(83 + 11 * 44, 3);
    expect(layout.width).toBeGreaterThan(206);
    for (const strip of layout.visible.slice(0, -1)) expect(strip).toBeCloseTo(44, 3);
  });

  it("gives every covered rune the same visible strip", () => {
    const layout = row(150, "EEEEEEEE");
    const strips = layout.visible.slice(0, -1);
    for (const strip of strips) expect(strip).toBeCloseTo(strips[0]!);
    expect(layout.visible.at(-1)).toBe(H);
  });
});

// #640: while a choice offers the runes, the row may grow over the Base beside it, so the
// covered runes keep a strip at least a touch target wide.
describe("runeReach", () => {
  it("reaches to the far edge of a Base after the row", () => {
    expect(runeReach({ start: 229, end: 435 }, { start: 447, end: 690 })).toBe(255);
  });

  it("reaches to the far edge of a Base before the row (the opponent's side)", () => {
    expect(runeReach({ start: 754, end: 960 }, { start: 300, end: 742 })).toBe(454);
  });

  it("does not reach without a Base beside the row", () => {
    expect(runeReach({ start: 0, end: 200 }, null)).toBe(0);
    expect(runeReach({ start: 0, end: 200 }, { start: 100, end: 400 })).toBe(0);
  });

  it("gives 6 exhausted runes at 1440x900 a step over 44px", () => {
    const layout = runeRowLayout({
      available: 206 + runeReach({ start: 229, end: 435 }, { start: 447, end: 690 }),
      cardWidth: 83,
      cardHeight: 115,
      gap: 4,
      exhausted: Array.from({ length: 6 }, () => true),
    });
    expect(layout.step).toBeGreaterThanOrEqual(44);
  });
});

// #642: on the desktop board the row covers only as much of the Base as a 44px step needs.
describe("runeSpreadReach", () => {
  const cards = { cardWidth: 83, cardHeight: 115, gap: 4 };

  it("takes no room over the Base when the row fits in its own width", () => {
    expect(runeSpreadReach(206, 255, { ...cards, exhausted: [false, false] }, 44)).toBe(0);
  });

  it("takes no room when its own overlap already steps 44px or more", () => {
    expect(runeSpreadReach(206, 255, { ...cards, exhausted: [true, false, false] }, 44)).toBe(0);
  });

  it("grows just enough for a 44px step, never the whole Base", () => {
    const exhausted = Array.from({ length: 6 }, () => true);
    const extra = runeSpreadReach(206, 255, { ...cards, exhausted }, 44);
    // Five 44px steps and the last rune whole: 220 + 115 = 335, so 129 past its own 206.
    expect(extra).toBe(129);
    expect(runeRowLayout({ ...cards, exhausted, available: 206 + extra }).step).toBeCloseTo(44, 3);
  });

  it("never grows past the Base", () => {
    const exhausted = Array.from({ length: 8 }, () => true);
    expect(runeSpreadReach(206, 100, { ...cards, exhausted }, 44)).toBe(100);
  });
});

// #683: a full row stacks its exhausted runes tight, with a count on the pile, so the ready
// runes keep their room instead of all runes sharing one unreadable overlap.
describe("runeRowLayout with stacking", () => {
  const stacked = (available: number, pattern: string) =>
    runeRowLayout({
      available,
      cardWidth: 50,
      cardHeight: 70,
      gap: 4,
      exhausted: [...pattern].map((c) => c === "E"),
      stack: true,
    });

  it("leaves a row with room as it is", () => {
    const layout = stacked(400, "REEE");
    expect(layout.step).toBeNull();
    expect(layout.stackedWith).toEqual([false, false, false, false]);
    expect(layout.stackCount).toEqual([0, 0, 0, 0]);
  });

  it("stacks the exhausted runes of a full row and keeps the ready one whole", () => {
    const layout = stacked(170, "REEE");
    expect(layout.visible[0]).toBe(50);
    const steps = layout.offsets.slice(1).map((at, i) => at - layout.offsets[i]!);
    expect(steps).toEqual([54, RUNE_STACK_STEP, RUNE_STACK_STEP]);
    expect(layout.stackedWith).toEqual([false, true, true, false]);
    // The count sits on the top card of the pile, the one that shows whole.
    expect(layout.stackCount).toEqual([0, 0, 0, 3]);
    expect(layout.width).toBeLessThanOrEqual(170);
  });

  it("counts each run of exhausted runes on its own", () => {
    const layout = stacked(200, "EERRREEE");
    expect(layout.stackCount).toEqual([0, 2, 0, 0, 0, 0, 0, 3]);
    expect(layout.stackedWith).toEqual([true, false, false, false, false, true, true, false]);
  });

  it("still overlaps the other steps when the stacks alone do not fit", () => {
    const layout = stacked(140, "RRRRREE");
    expect(layout.step).not.toBeNull();
    expect(layout.width).toBeLessThanOrEqual(140 + 1e-6);
    const steps = layout.offsets.slice(1).map((at, i) => at - layout.offsets[i]!);
    expect(steps.at(-1)).toBe(RUNE_STACK_STEP);
  });

  it("tightens the piles too when even a full pile passes the edge", () => {
    const layout = stacked(150, "EEEEEEEEEEEE");
    expect(layout.width).toBeLessThanOrEqual(150 + 1e-6);
    const steps = layout.offsets.slice(1).map((at, i) => at - layout.offsets[i]!);
    expect(Math.max(...steps)).toBeLessThan(RUNE_STACK_STEP);
    expect(layout.stackCount.at(-1)).toBe(12);
  });

  it("never stacks without the flag, so a choice keeps every rune its strip", () => {
    const layout = row(170, "REEE");
    expect(layout.stackedWith).toEqual([false, false, false, false]);
  });
});
