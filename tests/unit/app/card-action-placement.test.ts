import { describe, expect, it } from "vitest";
import { placeBy } from "@/components/table/card-action";

// #643: on a 390x844 phone the card's action pill (Play, Hide, Empower, Cancel)
// must not hide the runes the player pays with nor the hand. The empty chain slot
// right of End Turn is a dock the pill may use when nothing by the card is clear.

type Rect = { left: number; top: number; width: number; height: number };
const rect = (left: number, top: number, right: number, bottom: number): Rect => ({
  left,
  top,
  width: right - left,
  height: bottom - top,
});
const overlaps = (a: Rect, b: Rect) =>
  Math.min(a.left + a.width, b.left + b.width) > Math.max(a.left, b.left) &&
  Math.min(a.top + a.height, b.top + b.height) > Math.max(a.top, b.top);

const viewport = { width: 390, height: 844 };
const pill = { width: 259, height: 44 };
// The selected hand card, raised over the runes' band.
const anchor = rect(48, 700, 110, 790);
const runes = [rect(8, 582, 178, 652)];
const board = [
  rect(8, 652, 52, 712), // Rune Deck
  rect(188, 640, 290, 712), // Legend, Champion
  rect(296, 650, 385, 712), // piles
  rect(110, 712, 385, 795), // the rest of the hand
  rect(0, 795, 390, 844), // bottom rail
  rect(5, 517, 88, 565), // End Turn
  rect(0, 480, 390, 515), // your score track
  rect(188, 568, 383, 640), // Base
];
const chainSlot = rect(95, 517, 385, 565);

describe("placeBy (#643)", () => {
  it("docks the pill in the empty chain slot when nothing by the card is clear", () => {
    const at = placeBy(anchor, pill, viewport, [], board, { keep: runes, docks: [chainSlot] });
    const box = { left: at.left, top: at.top, ...pill };
    expect(overlaps(box, chainSlot)).toBe(true);
    expect(box.left).toBeGreaterThanOrEqual(chainSlot.left);
    expect(box.left + box.width).toBeLessThanOrEqual(chainSlot.left + chainSlot.width);
    for (const r of [...runes, ...board]) expect(overlaps(box, r)).toBe(false);
  });

  it("keeps a clear spot by the card ahead of the dock", () => {
    const free = rect(48, 400, 110, 490);
    const at = placeBy(free, pill, viewport, [], [], { docks: [chainSlot] });
    expect(at.side).toBe("above");
    expect(at.top + pill.height).toBeLessThanOrEqual(free.top);
  });

  it("skips a dock that a control already fills (the chain card, the showdown strip)", () => {
    const chainCard = rect(95, 517, 385, 565);
    const at = placeBy(anchor, pill, viewport, [], [...board, chainCard], {
      keep: runes,
      docks: [chainSlot],
    });
    expect(overlaps({ left: at.left, top: at.top, ...pill }, chainSlot)).toBe(false);
  });

  it("ignores a dock far from the card", () => {
    const far = rect(95, 100, 385, 148);
    const at = placeBy(anchor, pill, viewport, [], board, { keep: runes, docks: [far] });
    expect(overlaps({ left: at.left, top: at.top, ...pill }, far)).toBe(false);
  });

  it("with no clear spot, covers the hand before the runes", () => {
    const crowded = [...board.filter((r) => r !== board[5]), rect(0, 517, 390, 565)];
    // Raised higher, the spot above the card falls right on the runes.
    const raised = rect(48, 680, 110, 770);
    const at = placeBy(raised, pill, viewport, [], crowded, { keep: runes });
    expect(overlaps({ left: at.left, top: at.top, ...pill }, runes[0]!)).toBe(false);
  });
});
