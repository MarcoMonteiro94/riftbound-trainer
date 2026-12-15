// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  markTipSeen,
  parseSeenTips,
  readSeenTips,
  replayTips,
  SEEN_TIPS_EVENT,
  SEEN_TIPS_KEY,
} from "@/lib/sim/client/onboarding-store";

beforeEach(() => {
  window.localStorage.clear();
});

describe("onboarding tips storage", () => {
  it("starts empty and remembers dismissed tips in TIP_IDS order", () => {
    expect(readSeenTips()).toEqual([]);
    markTipSeen("firstMain");
    markTipSeen("mulligan");
    markTipSeen("firstMain");
    expect(readSeenTips()).toEqual(["mulligan", "firstMain"]);
    expect(JSON.parse(window.localStorage.getItem(SEEN_TIPS_KEY)!)).toEqual([
      "mulligan",
      "firstMain",
    ]);
  });

  it("ignores corrupt or unknown stored values", () => {
    expect(parseSeenTips("not json")).toEqual([]);
    expect(parseSeenTips('{"a":1}')).toEqual([]);
    expect(parseSeenTips('["mulligan","bogus",3]')).toEqual(["mulligan"]);
    window.localStorage.setItem(SEEN_TIPS_KEY, "oops");
    expect(readSeenTips()).toEqual([]);
  });

  it("notifies listeners when a tip is dismissed and when tips are replayed", () => {
    const events: Event[] = [];
    const listener = (event: Event) => events.push(event);
    window.addEventListener(SEEN_TIPS_EVENT, listener);
    markTipSeen("ready");
    replayTips();
    window.removeEventListener(SEEN_TIPS_EVENT, listener);
    expect(events).toHaveLength(2);
    expect(readSeenTips()).toEqual([]);
    expect(window.localStorage.getItem(SEEN_TIPS_KEY)).toBeNull();
  });
});
