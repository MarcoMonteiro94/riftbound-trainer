import { describe, expect, it } from "vitest";
import {
  BOARD_TEXT_SCALE_DEFAULT,
  BOARD_TEXT_SCALE_MAX,
  BOARD_TEXT_SCALE_MIN,
  BOARD_TEXT_SCALE_STEP,
  boardTextScaleFactor,
  boardTextScaleValueText,
  clampBoardTextScale,
  parseBoardTextScale,
} from "@/components/table/board-text-scale";

describe("board text scale", () => {
  it("keeps a readable default inside the slider range", () => {
    expect(BOARD_TEXT_SCALE_MIN).toBe(100);
    expect(BOARD_TEXT_SCALE_MAX).toBe(160);
    expect(BOARD_TEXT_SCALE_STEP).toBe(5);
    expect(BOARD_TEXT_SCALE_DEFAULT).toBe(130);
    expect(BOARD_TEXT_SCALE_DEFAULT).toBeGreaterThan(BOARD_TEXT_SCALE_MIN);
    expect(BOARD_TEXT_SCALE_DEFAULT).toBeLessThan(BOARD_TEXT_SCALE_MAX);
  });

  it("clamps and snaps values to the step", () => {
    expect(clampBoardTextScale(100)).toBe(100);
    expect(clampBoardTextScale(130)).toBe(130);
    expect(clampBoardTextScale(160)).toBe(160);
    expect(clampBoardTextScale(80)).toBe(100);
    expect(clampBoardTextScale(200)).toBe(160);
    expect(clampBoardTextScale(131)).toBe(130);
    expect(clampBoardTextScale(133)).toBe(135);
    expect(clampBoardTextScale(Number.NaN)).toBe(BOARD_TEXT_SCALE_DEFAULT);
  });

  it("parses storage values, falling back to the default", () => {
    expect(parseBoardTextScale(String(BOARD_TEXT_SCALE_DEFAULT))).toBe(130);
    expect(parseBoardTextScale("160")).toBe(160);
    expect(parseBoardTextScale("40")).toBe(100);
    expect(parseBoardTextScale("900")).toBe(160);
    expect(parseBoardTextScale("abc")).toBe(BOARD_TEXT_SCALE_DEFAULT);
    expect(parseBoardTextScale("")).toBe(BOARD_TEXT_SCALE_DEFAULT);
    expect(parseBoardTextScale(null)).toBe(BOARD_TEXT_SCALE_DEFAULT);
    expect(parseBoardTextScale(undefined)).toBe(BOARD_TEXT_SCALE_DEFAULT);
  });

  it("turns percent into the CSS factor and aria value text", () => {
    expect(boardTextScaleFactor(100)).toBe(1);
    expect(boardTextScaleFactor(130)).toBeCloseTo(1.3);
    expect(boardTextScaleFactor(160)).toBeCloseTo(1.6);
    expect(boardTextScaleFactor(90)).toBe(1);
    expect(boardTextScaleValueText(130)).toBe("130%");
    expect(boardTextScaleValueText(999)).toBe("160%");
  });
});
