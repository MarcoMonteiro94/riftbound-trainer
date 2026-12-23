// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createSettleLoop, SETTLE_MS } from "@/components/table/help/CoachMark";

describe("CoachMark settles by wall time (#1295)", () => {
  it("with 100ms frames, measures until about 600ms and the last measure lands after the deadline", () => {
    let time = 0;
    const measured: number[] = [];
    const frames: (() => void)[] = [];
    let nextHandle = 1;
    const loop = createSettleLoop(
      () => measured.push(time),
      (callback) => {
        frames.push(callback);
        return nextHandle++;
      },
      () => {
        frames.length = 0;
      },
      () => time,
    );
    loop.schedule();
    expect(measured).toEqual([]);
    let count = 0;
    while (frames.length > 0) {
      time += 100;
      const tick = frames.shift()!;
      tick();
      count += 1;
      expect(count).toBeLessThan(20);
    }
    expect(SETTLE_MS).toBe(600);
    expect(count).toBe(6);
    expect(time).toBeGreaterThanOrEqual(SETTLE_MS);
    expect(time).toBeLessThanOrEqual(SETTLE_MS + 100);
    expect(measured).toHaveLength(6);
    expect(measured.at(-1)).toBeGreaterThanOrEqual(SETTLE_MS);
  });
});
