import { describe, expect, it } from "vitest";
import { matchKnown } from "../../../scripts/play/property";
import { KNOWN } from "../../e2e/property/known";

describe("known violations classification (#1292)", () => {
  it("maps the unclickable battlefield ability button to #1297", () => {
    for (const detail of [
      "button[Abilities of Azir - Ascendant, unit, cost 6, 8 Might, exhausted, Tank, with Doran's Shield, Brutalizer attached] is covered by span[Brutalizer, gear, cost 2, ready, Equip, attached] (0/49 points reach it, at 780,736)",
      "button[Abilities of Azir - Ascendant, unit, cost 6, 6 Might, exhausted] is covered by ul[You's units at Aspirant's Climb] (0/49 points reach it, at 780,736)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)?.issue).toBe(1297);
    }
  });

  it("does not mask a different covered control behind a target overlay", () => {
    const detail =
      "button[Abilities of Gold, gear, cost 0, ready] is covered by button[Play here: Your Base] (0/49 points reach it, at 279,261)";
    expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    expect(
      matchKnown(
        { kind: "covered", detail: "button[View Brutalizer, gear] is covered by img[?] (0/49)" },
        KNOWN,
      ),
    ).toBeUndefined();
  });

  it("keeps the previous known Auto pay issue", () => {
    expect(
      matchKnown(
        {
          kind: "click-blocked",
          detail: '\"Auto pay for Block, spell, cost 2, ready\": locator.click: Timeout',
        },
        KNOWN,
      )?.issue,
    ).toBe(790);
  });
});
