import { describe, expect, it } from "vitest";
import {
  clearRoute,
  connector,
  distance,
  overlaps,
  placeCoachMark,
  placeTip,
  route,
  type Box,
  type Point,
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

/** Whether the segment a→b passes through the inside of box. */
function hits(a: Point, b: Point, target: Box): boolean {
  for (let t = 0; t <= 1; t += 0.01) {
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (
      x > target.left + 0.5 &&
      x < target.left + target.width - 0.5 &&
      y > target.top + 0.5 &&
      y < target.top + target.height - 0.5
    )
      return true;
  }
  return false;
}

describe("route", () => {
  const tip = box(800, 400, 300, 160);
  const anchor = box(100, 420, 300, 120);

  it("is the straight connector when nothing is in the way", () => {
    const path = route(tip, anchor, []);
    const straight = connector(tip, anchor);
    expect(path).toEqual([straight.from, straight.to]);
  });

  it("bends around a zone between the tip and its anchor, and still ends on the anchor", () => {
    const between = box(450, 440, 300, 140);
    const path = route(tip, anchor, [between]);
    expect(path.length).toBeGreaterThan(2);
    for (let i = 1; i < path.length; i += 1) {
      expect(hits(path[i - 1]!, path[i]!, between)).toBe(false);
    }
    const end = path[path.length - 1]!;
    expect(end.x).toBeGreaterThanOrEqual(anchor.left);
    expect(end.x).toBeLessThanOrEqual(anchor.left + anchor.width);
    expect(end.y).toBeGreaterThanOrEqual(anchor.top);
    expect(end.y).toBeLessThanOrEqual(anchor.top + anchor.height);
  });

  it("falls back to the straight line when every route is blocked", () => {
    const wall = box(0, 0, 1440, 900);
    const path = route(tip, anchor, [wall]);
    const straight = connector(tip, anchor);
    expect(path).toEqual([straight.from, straight.to]);
  });
});

// #628: the line never runs across a battlefield, and a spot whose line has no
// clear route is not a spot: the tip waits as a chip instead.
describe("clearRoute", () => {
  const tip = box(800, 400, 300, 160);
  const anchor = box(100, 420, 300, 120);

  it("returns the route when one is clear", () => {
    expect(clearRoute(tip, anchor, [])).toEqual(route(tip, anchor, []));
  });

  it("returns null when every route is blocked", () => {
    expect(clearRoute(tip, anchor, [box(0, 0, 1440, 900)])).toBeNull();
  });
});

describe("placeCoachMark accept", () => {
  it("skips the spots the caller rejects", () => {
    const anchor = box(600, 400, 200, 100);
    const point = placeCoachMark({
      viewport,
      anchor,
      size,
      obstacles: [],
      gap: 12,
      margin: 8,
      accept: (p) => p.y > 520,
    });
    expect(point).not.toBeNull();
    expect(point!.y).toBeGreaterThan(520);
  });

  it("drops the current spot once it is rejected", () => {
    const anchor = box(600, 400, 200, 100);
    const current = { x: 300, y: 420 };
    const point = placeCoachMark({
      viewport,
      anchor,
      size,
      obstacles: [],
      gap: 12,
      margin: 8,
      current,
      accept: (p) => p.x !== current.x || p.y !== current.y,
    });
    expect(point).not.toEqual(current);
  });

  it("returns null when every spot is rejected", () => {
    const anchor = box(600, 400, 200, 100);
    const point = placeCoachMark({
      viewport,
      anchor,
      size,
      obstacles: [],
      gap: 12,
      margin: 8,
      accept: () => false,
    });
    expect(point).toBeNull();
  });
});

describe("placeTip (#628)", () => {
  // The 1920x1080 board of the i597 shots: your score track on the far left,
  // two battlefields across the middle, the only free room right of them.
  const vp = { width: 1920, height: 1080 };
  const track = box(15, 615, 140, 360);
  const battlefields = [box(264, 365, 541, 349), box(813, 365, 541, 349)];
  const bands = [box(160, 0, 1300, 360), box(160, 720, 1300, 360)];
  const panel = box(1618, 4, 298, 1072);

  it("never draws its line across a battlefield: with no clear route it waits", () => {
    const placed = placeTip({
      viewport: vp,
      anchor: track,
      size,
      obstacles: [...battlefields, ...bands, panel],
      lineObstacles: battlefields,
      gap: 12,
      margin: 8,
    });
    if (placed !== null) {
      for (const bf of battlefields) {
        for (let i = 1; i < placed.line.length; i += 1) {
          expect(hits(placed.line[i - 1]!, placed.line[i]!, bf)).toBe(false);
        }
      }
    }
  });

  it("is placed with its line when a clear spot exists", () => {
    const anchor = box(600, 400, 200, 100);
    const placed = placeTip({
      viewport,
      anchor,
      size,
      obstacles: [],
      lineObstacles: [],
      gap: 12,
      margin: 8,
    });
    expect(placed).not.toBeNull();
    expect(placed!.line.length).toBeGreaterThanOrEqual(2);
    expect(overlaps(tipBox(placed!.at), anchor)).toBe(false);
  });

  it("returns null when the only free spots would cross a battlefield", () => {
    // The tip fits only right of a wall-to-wall battlefield, the anchor is left of it.
    const anchor = box(20, 400, 100, 100);
    const wall = box(140, 0, 900, 900);
    const placed = placeTip({
      viewport,
      anchor,
      size,
      obstacles: [wall],
      lineObstacles: [wall],
      gap: 12,
      margin: 8,
    });
    expect(placed).toBeNull();
  });
});
