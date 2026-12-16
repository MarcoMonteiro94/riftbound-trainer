import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, prospectiveCost, type CardDefinition, type Seat } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { attack, defsOf, dummy, free, makeGame, namedIn, placeAt, type Game } from "./helpers";

const vex = free("Vex - Cheerless");
const defender = dummy("vex-defender", 3);

const spell = (
  id: string,
  energyCost: number,
  powerCost: readonly ("fury" | "chaos")[] = [],
): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["fury"],
  energyCost,
  powerCost,
  tags: [],
});
const friendlySpell = spell("friendly-spell", 3, ["fury"]);
const cheapSpell = spell("cheap-spell", 1);
const enemySpell = spell("enemy-spell", 2, ["fury"]);
const friendlyUnit: CardDefinition = {
  id: "friendly-unit",
  name: "Friendly Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 3,
  powerCost: [],
  might: 2,
  tags: [],
};
const defs = defsOf(vex, defender, friendlySpell, cheapSpell, enemySpell, friendlyUnit);

function costOf(game: Game, seat: Seat, defId: string) {
  const id = game.state.players[seat].hand.find((card) => game.state.cards[card]!.defId === defId)!;
  return prospectiveCost(game.state, seat, id, game.defs[defId]!, game.defs, DEFAULT_RULES);
}

function stage() {
  const game = makeGame(
    {
      p1: {
        base: [vex.id],
        hand: [friendlySpell.id, cheapSpell.id, friendlyUnit.id],
      },
      p2: { base: [defender.id], hand: [enemySpell.id] },
    },
    defs,
  );
  const [vexId] = namedIn(game, "p1", "base", vex.id);
  const [defenderId] = namedIn(game, "p2", "base", defender.id);
  return { game, vexId: vexId!, defenderId: defenderId! };
}

describe("Vex - Cheerless: While I'm in combat, friendly spells cost [1][A] less to a minimum of [1], and enemy spells cost [1][A] more.", () => {
  it("is registered with the in-combat cost modifier passive", () => {
    expect(CARD_SCRIPTS["Vex - Cheerless"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { inCombat: true } },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            discount: { component: "energy", amount: 1, min: 1 },
          },
        },
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            discount: { component: "power", amount: 1 },
          },
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            sourceType: "spell",
            increase: { energy: 1, power: ["A"] },
          },
        },
      ],
    });
  });

  it("does not change spell costs while Vex is not in combat", () => {
    const { game } = stage();
    expect(costOf(game, "p1", friendlySpell.id)).toMatchObject({ energy: 3, power: ["fury"] });
    expect(costOf(game, "p1", cheapSpell.id)).toMatchObject({ energy: 1, power: [] });
    expect(costOf(game, "p2", enemySpell.id)).toMatchObject({ energy: 2, power: ["fury"] });
  });

  it("discounts friendly spells and taxes enemy spells while Vex is in combat", () => {
    const { game, vexId, defenderId } = stage();
    placeAt(game, 0, "p2", [defenderId]);
    attack(game, [vexId]);
    expect(game.state.showdown?.combat?.designations[vexId]).toBe("attacker");

    expect(costOf(game, "p1", friendlySpell.id)).toMatchObject({ energy: 2, power: [] });
    expect(costOf(game, "p1", cheapSpell.id)).toMatchObject({ energy: 1, power: [] });
    expect(costOf(game, "p1", friendlyUnit.id)).toMatchObject({ energy: 3, power: [] });

    const taxed = costOf(game, "p2", enemySpell.id);
    expect(taxed).not.toBeNull();
    expect(taxed!.energy).toBe(3);
    expect(taxed!.power).toHaveLength(2);
    expect(taxed!.power).toContain("fury");
    expect(taxed!.power).toContain("A");
  });
});
