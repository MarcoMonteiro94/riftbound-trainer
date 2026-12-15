// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
  BOT_LEVEL_STORAGE_KEY,
  SKIP_ANIMATION_STORAGE_KEY,
  parseBotLevel,
  storeBotLevel,
  storeSkipAnimation,
  storedBotLevel,
  storedSkipAnimation,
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

describe("the stored skip animation preference (#276)", () => {
  it("defaults to false and survives a reload once saved", () => {
    expect(storedSkipAnimation()).toBe(false);
    storeSkipAnimation(true);
    expect(window.localStorage.getItem(SKIP_ANIMATION_STORAGE_KEY)).toBe("true");
    expect(storedSkipAnimation()).toBe(true);
    storeSkipAnimation(false);
    expect(storedSkipAnimation()).toBe(false);
  });

  it("ignores an unexpected stored value", () => {
    window.localStorage.setItem(SKIP_ANIMATION_STORAGE_KEY, "maybe");
    expect(storedSkipAnimation()).toBe(false);
  });
});
