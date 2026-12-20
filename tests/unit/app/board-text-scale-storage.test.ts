// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOARD_TEXT_SCALE_CHANGE_EVENT,
  BOARD_TEXT_SCALE_DEFAULT,
  BOARD_TEXT_SCALE_STORAGE_KEY,
  parseBoardTextScale,
  readBoardTextScale,
  writeBoardTextScale,
} from "@/components/table/board-text-scale";

beforeEach(() => {
  window.localStorage.clear();
});

describe("board text scale storage", () => {
  it("defaults when nothing or junk is stored", () => {
    expect(readBoardTextScale()).toBe(BOARD_TEXT_SCALE_DEFAULT);
    window.localStorage.setItem(BOARD_TEXT_SCALE_STORAGE_KEY, "not-a-number");
    expect(readBoardTextScale()).toBe(BOARD_TEXT_SCALE_DEFAULT);
  });

  it("persists a clamped value and notifies subscribers", () => {
    const listener = vi.fn();
    window.addEventListener(BOARD_TEXT_SCALE_CHANGE_EVENT, listener);
    try {
      expect(writeBoardTextScale(150)).toBe(150);
      expect(window.localStorage.getItem(BOARD_TEXT_SCALE_STORAGE_KEY)).toBe("150");
      expect(readBoardTextScale()).toBe(150);
      expect(listener).toHaveBeenCalledTimes(1);

      expect(writeBoardTextScale(999)).toBe(160);
      expect(window.localStorage.getItem(BOARD_TEXT_SCALE_STORAGE_KEY)).toBe("160");
      expect(parseBoardTextScale(window.localStorage.getItem(BOARD_TEXT_SCALE_STORAGE_KEY))).toBe(
        160,
      );
    } finally {
      window.removeEventListener(BOARD_TEXT_SCALE_CHANGE_EVENT, listener);
    }
  });

  it("still applies the choice for the page when storage is blocked", () => {
    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      expect(writeBoardTextScale(145)).toBe(145);
    } finally {
      setItem.mockRestore();
    }
  });
});
