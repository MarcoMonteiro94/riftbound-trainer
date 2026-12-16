import { describe, expect, it } from "vitest";
import {
  connector,
  distance,
  overlaps,
  placeCoachMark,
  type Box,
} from "@/components/table/help/coach-placement";

const viewport = { width: 1440, height: 900 };
const size = { width: 300, height: 160 };
const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  width,
  height,
});
const tipBox = (point: { x: number; y: number }) => box(point.x, point.y, size.width, size.height);

describe("placeCoachMark", () => {
  it("sits next to the anchor without covering it", () => {
    const anchor = box(600, 400, 200, 100);
    const point = placeCoachMark({ viewport, anchor, size, obstacles: [], gap: 12, margin: 8 });
    expect(point).not.toBeNull();
    expect(overlaps(tipBox(point!), anchor)).toBe(false);
    expect(distance(tipBox(point!), anchor)).toBeLessThanOrEqual(24);
  });

  it("never covers a control and keeps the gap to it", () => {
    const anchor = box(1190, 560, 240, 40);
    const obstacles = [
      box(1190, 600, 240, 48), // Confirm
      box(1190, 650, 115, 44), // Chaos Rune
      box(1310, 650, 115, 44), // Fury Rune
      box(0, 820, 1440, 80), // the hand
    ];
    const point = placeCoachMark({ viewport, anchor, size, obstacles, gap: 12, margin: 8 });
    expect(point).not.toBeNull();
    for (const control of [anchor, ...obstacles]) {
      expect(distance(tipBox(point!), control)).toBeGreaterThanOrEqual(12);
    }
    expect(point!.x).toBeGreaterThanOrEqual(8);
    expect(point!.x + size.width).toBeLessThanOrEqual(viewport.width - 8);
    expect(point!.y + size.height).toBeLessThanOrEqual(viewport.height - 8);
  });

  it("returns null when no free spot is left, so the tip waits", () => {
    const anchor = box(0, 0, 10, 10);
    const obstacles = [box(0, 0, 1440, 900)];
    expect(placeCoachMark({ viewport, anchor, size, obstacles, gap: 12, margin: 8 })).toBeNull();
  });

  it("returns null when the tip is larger than the viewport", () => {
    const anchor = box(0, 0, 10, 10);
    const small = { width: 200, height: 100 };
    expect(
      placeCoachMark({ viewport: small, anchor, size, obstacles: [], gap: 12, margin: 8 }),
    ).toBeNull();
  });

  it("keeps the current spot while it stays free", () => {
    const anchor = box(600, 400, 200, 100);
    const current = { x: 40, y: 40 };
    expect(
      placeCoachMark({ viewport, anchor, size, obstacles: [], gap: 12, margin: 8, current }),
    ).toEqual(current);
    const moved = placeCoachMark({
      viewport,
      anchor,
      size,
      obstacles: [box(30, 30, 100, 100)],
      gap: 12,
      margin: 8,
      current,
    });
    expect(moved).not.toEqual(current);
  });
});

describe("connector", () => {
  it("joins the facing edges of two boxes side by side", () => {
    const line = connector(box(0, 0, 100, 100), box(200, 20, 50, 50));
    expect(line.from).toEqual({ x: 100, y: 45 });
    expect(line.to).toEqual({ x: 200, y: 45 });
  });

  it("joins the corners of two boxes apart on both axes", () => {
    const line = connector(box(0, 0, 100, 100), box(200, 300, 50, 50));
    expect(line.from).toEqual({ x: 100, y: 100 });
    expect(line.to).toEqual({ x: 200, y: 300 });
  });
});
