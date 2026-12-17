import { describe, expect, it } from "vitest";

import {
  BOARD_LOGICAL_HEIGHT,
  BOARD_LOGICAL_WIDTH,
  boardCanvas,
} from "@/components/table/board-canvas";

// #642: the desktop board renders at one logical size and scales to the field beside the panel.
describe("boardCanvas", () => {
  it("is 1:1 at the 1440x900 field", () => {
    expect(boardCanvas(BOARD_LOGICAL_WIDTH, BOARD_LOGICAL_HEIGHT)).toEqual({
      scale: 1,
      width: BOARD_LOGICAL_WIDTH,
      height: BOARD_LOGICAL_HEIGHT,
    });
  });

  it("shrinks to the short side on a small screen and fills the field", () => {
    const canvas = boardCanvas(1020, 622)!;
    expect(canvas.scale).toBeCloseTo(622 / BOARD_LOGICAL_HEIGHT, 6);
    expect(canvas.height).toBeCloseTo(BOARD_LOGICAL_HEIGHT, 6);
    expect(canvas.width * canvas.scale).toBeCloseTo(1020, 6);
    expect(canvas.width).toBeGreaterThan(BOARD_LOGICAL_WIDTH);
  });

  it("grows on a big screen", () => {
    const canvas = boardCanvas(2312, 1292)!;
    expect(canvas.scale).toBeGreaterThan(1);
    expect(canvas.height * canvas.scale).toBeCloseTo(1292, 6);
  });

  it("is null before the field has a size", () => {
    expect(boardCanvas(0, 600)).toBeNull();
    expect(boardCanvas(800, 0)).toBeNull();
  });
});
