// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  BOT_LEVEL_STORAGE_KEY,
  parseBotLevel,
  storeBotLevel,
  storedBotLevel,
} from "@/app/practice/practice-params";

afterEach(() => window.localStorage.clear());

describe("the stored bot level", () => {
  it("remembers the chosen level in localStorage", () => {
    expect(storedBotLevel()).toBeNull();
    storeBotLevel("dificil");
    expect(window.localStorage.getItem(BOT_LEVEL_STORAGE_KEY)).toBe("dificil");
    expect(storedBotLevel()).toBe("dificil");
  });

  it("ignores a value that is not a level", () => {
    window.localStorage.setItem(BOT_LEVEL_STORAGE_KEY, "expert");
    expect(storedBotLevel()).toBeNull();
    expect(parseBotLevel("mestre")).toBe("mestre");
    expect(parseBotLevel(null)).toBeNull();
  });
});
