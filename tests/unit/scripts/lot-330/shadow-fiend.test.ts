import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword, keywordValue } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const fiend = free("Shadow Fiend");
const defs = defsOf(fiend);
const providers = DEFAULT_RULES.effectProviders;

describe("Shadow Fiend: [Empower] [2][fury]. [Empowered][>] I have [Assault 3].", () => {
  it("is registered with the Empower cost and the Empowered Assault 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadow Fiend")).toBe(true);
    expect(CARD_SCRIPTS["Shadow Fiend"]!.keywords).toEqual(
      expect.arrayContaining([
        { id: "empower", value: { energy: 2, power: ["fury"] } },
        expect.objectContaining({
          id: "empowered",
          ability: expect.objectContaining({
            kind: "passive",
            effects: [
              {
                affects: "self",
                op: { kind: "grantKeyword", keyword: { id: "assault", value: 3 } },
                duration: "whileSourceOnBoard",
              },
            ],
          }),
        }),
      ]),
    );
  });

  it("has no Assault until Empowered, then Assault 3", () => {
    const game = makeGame({ p1: { base: [fiend.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", fiend.id);
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(false);
    game.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit!,
      abilityId: "kw:empower:0",
    });
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(hasKeyword(game.state, game.defs, unit!, "assault", providers)).toBe(true);
    expect(keywordValue(game.state, game.defs, unit!, "assault", providers)).toBe(3);
  });

  it("rejects Empower without its Energy and Fury", () => {
    const game = makeGame({ p1: { base: [fiend.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", fiend.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: unit!,
          abilityId: "kw:empower:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
