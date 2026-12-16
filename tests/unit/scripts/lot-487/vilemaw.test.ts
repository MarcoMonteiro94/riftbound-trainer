import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  attack,
  defsOf,
  dummy,
  finishCombat,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
} from "./helpers";

const vilemaw = free("Vilemaw");
const weaker = dummy("weaker-enemy", 4);
const equal = dummy("equal-enemy", 8);
const gust = free("Gust");
const defs = defsOf(vilemaw, weaker, equal, gust);

function combatAgainst(defenderId: string) {
  const game = makeGame({ p1: { base: [vilemaw.id] }, p2: { base: [defenderId] } }, defs);
  const [attacker] = namedIn(game, "p1", "base", vilemaw.id);
  const [defender] = namedIn(game, "p2", "base", defenderId);
  placeAt(game, 0, "p2", [defender!]);
  attack(game, [attacker!]);
  finishCombat(game);
  return { game, attackerId: attacker!, defenderId: defender! };
}

describe("Vilemaw: [Ambush]. Enemy units here with less Might than me don't deal combat damage. When I hold, draw 1.", () => {
  it("is registered with Ambush, the Might filter and the hold draw trigger", () => {
    expect(CARD_SCRIPTS["Vilemaw"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Vilemaw"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", controller: "enemy", location: "here", mightBelowSource: true },
          op: { kind: "restriction", action: "dealCombatDamage" },
        },
      ],
    });
    expect(CARD_SCRIPTS["Vilemaw"]!.abilities[1]).toMatchObject({
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("an enemy with less Might here deals no combat damage", () => {
    const { game } = combatAgainst(weaker.id);
    expect(namedIn(game, "p1", "trash", vilemaw.id)).toHaveLength(0);
    expect(namedIn(game, "p2", "trash", weaker.id)).toHaveLength(1);
  });

  it("an enemy with Might equal to Vilemaw still deals combat damage", () => {
    const { game } = combatAgainst(equal.id);
    expect(namedIn(game, "p1", "trash", vilemaw.id)).toHaveLength(1);
  });

  it("draws 1 when it holds", () => {
    const game = makeGame(
      {
        p1: { base: [vilemaw.id], mainDeck: Array<string>(8).fill(gust.id) },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", vilemaw.id);
    placeAt(game, 0, "p1", [unit!]);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });
});
