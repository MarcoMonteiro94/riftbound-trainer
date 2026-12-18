import { describe, expect, it } from "vitest";
import { confirmsOnTap, targetPickSheet } from "@/components/table/decision-layout";

// #579: in target mode, a single target is chosen with one tap; the phone
// sheet is only for several targets (or the list), and starts folded.
describe("target pick (#579)", () => {
  const one = { min: 1, max: 1, options: 2 };
  const two = { min: 0, max: 2, options: 3 };

  it("one tap confirms a single target of a play, on the table", () => {
    expect(confirmsOnTap({ targeting: true, onTable: true, bounds: one })).toBe(true);
  });

  it("keeps Confirm outside target mode, off the table, for up to 1 or for several", () => {
    expect(confirmsOnTap({ targeting: false, onTable: true, bounds: one })).toBe(false);
    expect(confirmsOnTap({ targeting: true, onTable: false, bounds: one })).toBe(false);
    expect(confirmsOnTap({ targeting: true, onTable: true, bounds: { min: 0, max: 1 } })).toBe(
      false,
    );
    expect(confirmsOnTap({ targeting: true, onTable: true, bounds: two })).toBe(false);
  });

  it("hides the phone sheet for a single target, folds it for several", () => {
    const base = { targeting: true, onTable: true };
    expect(targetPickSheet({ ...base, bounds: one, selected: 0 })).toBe("hidden");
    expect(targetPickSheet({ ...base, bounds: two, selected: 0 })).toBe("collapsed");
    // A tap the engine refused leaves the choice selected: the sheet opens with Confirm.
    expect(targetPickSheet({ ...base, bounds: one, selected: 1 })).toBe("open");
  });

  it("keeps Confirm for a single friendly-only target and keeps the phone sheet hidden (#735)", () => {
    const base = { targeting: true, onTable: true, bounds: one, onlyFriendly: true };
    expect(confirmsOnTap(base)).toBe(false);
    expect(targetPickSheet({ ...base, selected: 0 })).toBe("hidden");
    expect(targetPickSheet({ ...base, selected: 1 })).toBe("hidden");
  });

  it("leaves every other choice of objects as it was", () => {
    expect(targetPickSheet({ targeting: false, onTable: true, bounds: one, selected: 0 })).toBe(
      "open",
    );
    expect(targetPickSheet({ targeting: true, onTable: false, bounds: one, selected: 0 })).toBe(
      "open",
    );
  });
});
