import { describe, expect, it } from "vitest";
import {
  legalIntents,
  moveCard,
  type CardDefinition,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const heimerdinger = free("Heimerdinger - Inventor");

const exhaustAbility = (id: string, amount: number) => ({
  id,
  kind: "activated" as const,
  cost: { exhaustSelf: true as const },
  effect: { kind: "gainXp" as const, amount },
});

const legend: CardDefinition = {
  id: "heimer-legend",
  name: "Heimer Legend",
  type: "legend",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [exhaustAbility("legendAct", 1)],
};
const allyUnit: CardDefinition = {
  id: "heimer-ally-unit",
  name: "Heimer Ally Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  abilities: [exhaustAbility("allyAct", 2)],
};
const allyGear: CardDefinition = {
  id: "heimer-ally-gear",
  name: "Heimer Ally Gear",
  type: "gear",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [exhaustAbility("gearAct", 3)],
};
const enemyUnit: CardDefinition = {
  id: "heimer-enemy-unit",
  name: "Heimer Enemy Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  abilities: [exhaustAbility("enemyAct", 4)],
};
const otherUnit: CardDefinition = {
  id: "heimer-other-unit",
  name: "Heimer Other Unit",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  abilities: [
    {
      id: "paidAct",
      kind: "activated",
      cost: { energy: 1 },
      effect: { kind: "gainXp", amount: 5 },
    },
  ],
};

const defs = defsOf(heimerdinger, legend, allyUnit, allyGear, enemyUnit, otherUnit);

function stage() {
  const game = makeGame(
    {
      p1: {
        legend: legend.id,
        base: [heimerdinger.id, allyUnit.id, allyGear.id, otherUnit.id],
      },
      p2: { base: [enemyUnit.id] },
    },
    defs,
  );
  const [heimer] = namedIn(game, "p1", "base", heimerdinger.id);
  const [leader] = namedIn(game, "p1", "legendZone", legend.id);
  const [unit] = namedIn(game, "p1", "base", allyUnit.id);
  const [gear] = namedIn(game, "p1", "base", allyGear.id);
  const [enemy] = namedIn(game, "p2", "base", enemyUnit.id);
  return { game, heimer: heimer!, leader: leader!, unit: unit!, gear: gear!, enemy: enemy! };
}

type ActivateIntent = Extract<IntentInput, { type: "activateAbility" }>;

function grantedIntents(game: Game, heimer: CardInstanceId): ActivateIntent[] {
  return legalIntents(game.state, "p1", game.defs).filter(
    (intent): intent is ActivateIntent =>
      intent.type === "activateAbility" &&
      intent.sourceId === heimer &&
      intent.abilityId.includes("grant:"),
  );
}

function findFrom(intents: ActivateIntent[], sourceId: CardInstanceId): ActivateIntent {
  return intents.find((intent) => intent.abilityId.includes(`from:${sourceId}:`))!;
}

describe("Heimerdinger - Inventor: I have all [E] abilities of all friendly legends, units, and gear.", () => {
  it("is registered with the dynamic exhaust-ability grant", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Heimerdinger - Inventor")).toBe(true);
    expect(CARD_SCRIPTS["Heimerdinger - Inventor"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantActivatedAbilities",
            from: { type: ["legend", "unit", "gear"], controller: "friendly" },
            exhaust: true,
          },
        },
      ],
    });
  });

  it("gains the [E] abilities of friendly legends, units and gear only", () => {
    const { game, heimer } = stage();
    const intents = grantedIntents(game, heimer);
    expect(intents).toHaveLength(3);
  });

  it("activates a copied [E] ability, exhausting Heimerdinger and running its effect", () => {
    const { game, heimer, gear } = stage();
    const intent = findFrom(grantedIntents(game, heimer), gear);
    expect(intent.payWith ?? []).toEqual([]);
    game.apply(intent);
    resolveAll(game);
    expect(game.state.cards[heimer]!.exhausted).toBe(true);
    expect(game.state.players.p1.xp).toBe(3);
    expect(game.state.cards[gear]!.exhausted).toBeFalsy();

    expect(rejectionOf(() => game.apply(intent)).code).toBe("card_exhausted");
  });

  it("can activate another copied ability after Heimerdinger readies", () => {
    const { game, heimer, leader } = stage();
    const intents = grantedIntents(game, heimer);
    game.apply(findFrom(intents, leader));
    resolveAll(game);
    game.edit((draft) => {
      draft.cards[heimer]!.exhausted = false;
    });
    game.apply(findFrom(grantedIntents(game, heimer), leader));
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(2);
  });

  it("loses a copied ability when its source leaves the board", () => {
    const { game, heimer, gear, unit } = stage();
    game.edit((draft) => {
      moveCard(draft, gear, { zone: "trash", seat: "p1" });
    });
    const intents = grantedIntents(game, heimer);
    expect(intents).toHaveLength(2);
    expect(intents.some((intent) => intent.abilityId.includes(`from:${gear}:`))).toBe(false);
    expect(intents.some((intent) => intent.abilityId.includes(`from:${unit}:`))).toBe(true);
  });
});
