import { describe, expect, it } from "vitest";
import { freeBand } from "@/components/cards/CardPreview";
import { curve } from "@/components/table/TargetArrow";

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

describe("freeBand", () => {
  it("returns the whole area without obstacles", () => {
    expect(freeBand({ top: 0, bottom: 500 }, [])).toEqual({ top: 0, bottom: 500 });
  });

  it("picks the tallest strip between obstacles", () => {
    const band = freeBand({ top: 0, bottom: 800 }, [
      { top: 100, bottom: 160 },
      { top: 600, bottom: 700 },
    ]);
    expect(band).toEqual({ top: 160, bottom: 600 });
  });

  it("merges overlapping obstacles and ignores those outside the area", () => {
    const band = freeBand({ top: 100, bottom: 400 }, [
      { top: 0, bottom: 50 },
      { top: 150, bottom: 250 },
      { top: 200, bottom: 300 },
      { top: 450, bottom: 500 },
    ]);
    expect(band).toEqual({ top: 300, bottom: 400 });
  });
});

describe("curve", () => {
  const parse = (d: string) => d.match(/-?\d+(\.\d+)?/g)!.map(Number);

  it("leaves the source from the side facing the target", () => {
    const [sx, sy] = parse(curve(box(1000, 100, 200, 100), box(300, 500, 60, 80)));
    expect(sx).toBe(1000);
    expect(sy).toBe(150);
  });

  it("keeps the control point above the hand floor", () => {
    const [, , , cy] = parse(curve(box(1000, 100, 200, 100), box(300, 500, 60, 80), 560));
    expect(cy).toBeLessThanOrEqual(560);
  });

  it("ends short of the target center so the arrowhead stays visible", () => {
    const values = parse(curve(box(1000, 100, 200, 100), box(300, 500, 60, 80)));
    const [ex, ey] = values.slice(-2);
    const center = { x: 330, y: 540 };
    expect(Math.hypot(ex! - center.x, ey! - center.y)).toBeGreaterThan(5);
  });
});
