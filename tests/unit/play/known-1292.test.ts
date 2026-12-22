import { describe, expect, it } from "vitest";
import { matchKnown } from "../../../scripts/play/property";
import { KNOWN } from "../../e2e/property/known";

describe("known violations classification (#1292)", () => {
  it("no longer accepts a covered battlefield ability button after #1322", () => {
    for (const detail of [
      "button[Abilities of Azir - Ascendant, unit, cost 6, 8 Might, exhausted, Tank, with Doran's Shield, Brutalizer attached] is covered by span[Brutalizer, gear, cost 2, ready, Equip, attached] (0/49 points reach it, at 780,736)",
      "button[Abilities of Azir - Ascendant, unit, cost 6, 6 Might, exhausted] is covered by ul[You's units at Aspirant's Climb] (0/49 points reach it, at 780,736)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    }
  });

  it("does not mask another coverer for an Abilities button", () => {
    for (const detail of [
      "button[Abilities of Azir - Ascendant, unit, cost 6, 6 Might, exhausted] is covered by div[Overlay] (0/49 points reach it)",
      "button[Abilities of Azir - Ascendant, unit, cost 6, 6 Might, exhausted] is covered by button[Play here: Your Base] (0/49 points reach it)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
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

  it("classifies the Play bar covering the auto-resolve toggle or chain buttons as #1308", () => {
    for (const coverer of [
      "button[Confirm play]",
      "button[Choose runes]",
      "button[View card]",
      "div[Play action]",
    ]) {
      expect(
        matchKnown(
          {
            kind: "covered",
            detail: `input[?] is covered by play-action > ${coverer} (1/49 points reach it, at 88,808)`,
          },
          KNOWN,
        )?.issue,
      ).toBe(1308);
    }
    for (const control of ["Resolve", "Pass", "Pass Focus", "End Turn"]) {
      expect(
        matchKnown(
          {
            kind: "covered",
            detail: `button[${control}] is covered by play-action > div[Play action] (2/49 points reach it, at 296,518)`,
          },
          KNOWN,
        )?.issue,
      ).toBe(1308);
    }
    for (const detail of [
      "input[?] is covered by div[Scrim] (0/49 points reach it, at 88,808)",
      "input[?] is covered by svg[?] (0/49 points reach it, at 88,808)",
      "input[?] is covered by play-action > button[Cancel] (0/49 points reach it, at 88,700)",
      "button[Confirm play] is covered by play-action > button[Confirm play] (0/49 points reach it, at 88,808)",
      "button[Choose Chaos Rune] is covered by play-action > div[Play action] (0/49 points reach it, at 88,808)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    }
  });

  it("classifies the remaining 23/12 nightly findings in narrow #1341/#1342/#1343 entries", () => {
    // #1341: Choose de unidade sob a imagem de outra carta do mesmo leque, 0/49.
    expect(
      matchKnown(
        {
          kind: "covered",
          detail:
            "button[Choose Dune Drake, unit, cost 5, 6 Might, ready, buffed] is covered by img[?] (0/49 points reach it, at 394,146)",
        },
        KNOWN,
      )?.issue,
    ).toBe(1341);
    for (const detail of [
      "button[Choose Dune Drake, unit, cost 5, 6 Might] is covered by img[?] (7/49 points reach it, at 394,146)",
      "button[Move Dune Drake, unit, cost 5, 6 Might] is covered by img[?] (0/49 points reach it, at 394,146)",
      "button[Choose Dune Drake, unit, cost 5, 6 Might] is covered by div[Scrim] (0/49 points reach it, at 394,146)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    }
    // #1342: View de unidade com 3+ Equipment inteira (0/49) sob as próprias etiquetas.
    expect(
      matchKnown(
        {
          kind: "covered",
          detail:
            "button[View Apprentice Smith, unit, cost 2, 13 Might, exhausted, Deathknell, with Hand Hammer, Brutalizer, B.F. Sword, B.F. Sword, Sacred Shears attached] is covered by span[B.F. Sword] (0/49 points reach it, at 204,570)",
        },
        KNOWN,
      )?.issue,
    ).toBe(1342);
    for (const detail of [
      "button[View Daring Poro, unit, cost 2, 4 Might, exhausted, with Sacred Shears, Soul Sword attached] is covered by span[Soul Sword] (0/49 points reach it, at 204,570)",
      "button[Move Apprentice Smith, unit, cost 2, 13 Might, with Hand Hammer, Brutalizer, B.F. Sword attached] is covered by span[B.F. Sword] (0/49 points reach it, at 204,570)",
      "button[View Apprentice Smith, unit, cost 2, 13 Might, with Hand Hammer, Brutalizer, B.F. Sword attached] is covered by span[B.F. Sword] (7/49 points reach it, at 204,570)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    }
    // #1343: View/Choose de unidade coberto pelo aviso do bot (log-toast).
    for (const verb of ["View", "Choose"]) {
      expect(
        matchKnown(
          {
            kind: "covered",
            detail: `button[${verb} Crackshot Corsair, unit, cost 3, 3 Might, exhausted] is covered by button[Bot Ended the turn] (7/49 points reach it, at 298,28)`,
          },
          KNOWN,
        )?.issue,
      ).toBe(1343);
    }
    for (const detail of [
      "button[View Hand Hammer, gear, cost 2, ready] is covered by button[Bot Ended the turn] (7/49 points reach it, at 298,28)",
      "button[View Crackshot Corsair, unit, cost 3, 3 Might] is covered by button[Play here: Base] (7/49 points reach it, at 298,28)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    }
  });

  it("classifies only Recycle buttons covered by battlefield units as #1336", () => {
    for (const detail of [
      "button[Recycle Chaos Rune, ready] is covered by ul[You's units at Void Gate] (0/49 points reach it, at 510,825)",
      "button[Recycle Fury Rune, exhausted] is covered by ul[Bot's units at Navori Fighting Pit] (0/49 points reach it, at 510,825)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)?.issue).toBe(1336);
    }
    for (const detail of [
      "button[Recycle Chaos Rune, ready] is covered by span[Chaos Rune0 of 1] (0/49 points reach it, at 510,825)",
      "button[Choose Chaos Rune, exhausted] is covered by ul[You's units at Void Gate] (0/49 points reach it, at 510,825)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)).toBeUndefined();
    }
  });

  it("classifies a Choose rune target under the Decision as #1309", () => {
    for (const detail of [
      "button[Choose Chaos Rune, exhausted] is covered by span[Chaos Rune0 of 1] (0/49 points reach it, at 90,260)",
      "button[Choose Chaos Rune, exhausted] is covered by button[Hide list] (0/49 points reach it, at 90,260)",
      "button[Choose Doran's Shield, gear, cost 1, ready, Equip, attached to Daring Poro] is covered by p[0 of up to 1 chosen] (0/49 points reach it, at 77,444)",
      "button[Choose Hand Hammer, gear, cost 2, ready, Equip, attached to Clockwork Keeper] is covered by button[Doran's Shield (at Aspirant's Climb, att] (0/49 points reach it, at 309,510)",
    ]) {
      expect(matchKnown({ kind: "covered", detail }, KNOWN)?.issue).toBe(1309);
    }
    expect(
      matchKnown(
        {
          kind: "covered",
          detail:
            "button[Choose Daring Poro, unit] is covered by button[Play here: Your Base] (0/49)",
        },
        KNOWN,
      ),
    ).toBeUndefined();
  });

  it("no longer accepts an attached-gear click timeout or covered equipped View after #1322", () => {
    for (const violation of [
      {
        kind: "click-blocked",
        detail:
          '\"Choose Daring Poro, unit, cost 2, 3 Might, exhausted, Assault 1, with Hand Hammer attached\": locator.click: Timeout 2500ms exceeded.',
      },
      {
        kind: "covered",
        detail:
          "button[View Daring Poro, unit, cost 2, 3 Might, exhausted, with Hand Hammer attached] is covered by span[Hand Hammer] (0/49 points reach it, at 77,444)",
      },
    ]) {
      expect(matchKnown(violation, KNOWN)).toBeUndefined();
    }
    expect(
      matchKnown(
        {
          kind: "click-blocked",
          detail:
            '\"Choose Petty Officer, unit, cost 5, 5 Might, exhausted\": locator.click: Timeout 2500ms exceeded.',
        },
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
