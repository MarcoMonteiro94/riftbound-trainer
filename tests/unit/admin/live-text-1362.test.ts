import { describe, expect, it } from "vitest";
import { agoLabel, durationLabel, turnLabel } from "@/app/admin/personas/live-matches-text";

describe("live matches labels (#1362)", () => {
  it("formats duration, age and turn", () => {
    expect(durationLabel(20_000)).toBe("<1 min");
    expect(durationLabel(12 * 60_000)).toBe("12 min");
    expect(durationLabel(65 * 60_000)).toBe("1 h 5 min");
    expect(agoLabel(0, 10_000)).toBe("just now");
    expect(agoLabel(0, 3 * 3_600_000)).toBe("3 h ago");
    expect(agoLabel(0, 49 * 3_600_000)).toBe("2 d ago");
    expect(turnLabel(null)).toBe("Turn unknown");
    expect(turnLabel("pending")).toBe("Turn …");
    expect(turnLabel({ turn: null })).toBe("Setup");
    expect(turnLabel({ turn: 4 })).toBe("Turn 4");
  });
});
