// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  FIRST_MATCH_DONE_EVENT,
  FIRST_MATCH_DONE_KEY,
  hasCompletedFirstMatch,
  markFirstMatchCompleted,
} from "@/app/play/tutorial";
import { playPracticeHref } from "@/app/play/equipped-deck";

beforeEach(() => {
  window.localStorage.clear();
});

describe("play tutorial state", () => {
  it("starts incomplete and remembers the first completed match", () => {
    expect(hasCompletedFirstMatch()).toBe(false);
    const events: Event[] = [];
    const listener = (event: Event) => events.push(event);
    window.addEventListener(FIRST_MATCH_DONE_EVENT, listener);
    markFirstMatchCompleted();
    window.removeEventListener(FIRST_MATCH_DONE_EVENT, listener);
    expect(window.localStorage.getItem(FIRST_MATCH_DONE_KEY)).toBe("1");
    expect(hasCompletedFirstMatch()).toBe(true);
    expect(events).toHaveLength(1);
  });

  it("reads the completed marker from the given storage and tolerates blocked storage", () => {
    const store = {
      getItem: () => "1",
      setItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(hasCompletedFirstMatch(store)).toBe(true);
    expect(() => markFirstMatchCompleted(store)).not.toThrow();
  });

  it("sets the bot level only when one is given", () => {
    expect(
      new URL(
        playPracticeHref({ opponent: "bot", equippedId: "annie" }),
        "http://x",
      ).searchParams.get("level"),
    ).toBeNull();
    expect(
      new URL(
        playPracticeHref({ opponent: "hotseat", equippedId: "annie", level: "facil" }),
        "http://x",
      ).searchParams.get("level"),
    ).toBeNull();
  });
});
