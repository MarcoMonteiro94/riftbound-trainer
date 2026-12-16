import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  dummy,
  free,
  makeGame,
  namedIn,
  optionsOf,
  opponentsTurn,
  placeAt,
  resolveAll,
  spellDef,
} from "./helpers";

const alpha = free("Alpha Wildclaw");
const low = dummy("low-ally", 4);
const equal = dummy("equal-ally", 7);
const baseLow = dummy("base-low-ally", 3);
const targetSpell = spellDef("target-spell", "Target Spell");
const targetScript = {
  name: "Target Spell",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "stun", target: { bound: "unit" } },
    ],
  },
};
const defs = defsOf(alpha, low, equal, baseLow, targetSpell);

describe("Alpha Wildclaw: [Tank]. Your units here with less Might than me can't be chosen by enemy spells and abilities.", () => {
  it("is registered with Tank and the per-location Might-lower untargetable passive", () => {
    expect(CARD_SCRIPTS["Alpha Wildclaw"]!.keywords).toEqual([{ id: "tank" }]);
    expect(CARD_SCRIPTS["Alpha Wildclaw"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: {
            type: "unit",
            controller: "friendly",
            location: "here",
            mightBelowSource: true,
          },
          op: { kind: "untargetable", by: "enemy" },
        },
      ],
    });
  });

  it("protects only weaker friendly units at the same location from enemy spells", () => {
    const game = makeGame(
      {
        p1: { base: [alpha.id, low.id, equal.id, baseLow.id] },
        p2: { hand: [targetSpell.id] },
      },
      defs,
      [targetScript],
    );
    const [alphaId] = namedIn(game, "p1", "base", alpha.id);
    const [lowId] = namedIn(game, "p1", "base", low.id);
    const [equalId] = namedIn(game, "p1", "base", equal.id);
    const [baseLowId] = namedIn(game, "p1", "base", baseLow.id);
    placeAt(game, 0, "p1", [alphaId!, lowId!, equalId!]);
    opponentsTurn(game);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    game.play(targetSpell.id);
    const options = optionsOf(game);
    expect(options).toContain(alphaId);
    expect(options).toContain(equalId);
    expect(options).toContain(baseLowId);
    expect(options).not.toContain(lowId);
    game.decide([equalId!]);
    resolveAll(game);
    expect(game.state.cards[equalId!]!.stunned).toBe(true);
  });
});
