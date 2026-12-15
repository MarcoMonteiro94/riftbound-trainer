import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  legalIntents,
  prospectiveCost,
  type CardDefinition,
} from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const researchers = free("Applied Researchers");
const costlySpell: CardDefinition = {
  id: "costly-test-spell",
  name: "Costly Test Spell",
  type: "spell",
  domains: ["calm"],
  energyCost: 3,
  powerCost: ["calm"],
  tags: [],
};
const cheapSpell: CardDefinition = {
  id: "cheap-test-spell",
  name: "Cheap Test Spell",
  type: "spell",
  domains: ["calm"],
  energyCost: 1,
  powerCost: [],
  tags: [],
};
const costlyUnit: CardDefinition = {
  id: "costly-test-unit",
  name: "Costly Test Unit",
  type: "unit",
  domains: ["calm"],
  energyCost: 3,
  powerCost: [],
  might: 2,
  tags: [],
};
const defs = defsOf(researchers, costlySpell, cheapSpell, costlyUnit);

function activate(game: Game, sourceId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId: "kw:empower:0",
  });
}

function empower(game: Game, sourceId: string) {
  const intent = legalIntents(game.state, "p1", game.defs).find(
    (candidate) =>
      candidate.type === "activateAbility" &&
      candidate.sourceId === sourceId &&
      candidate.abilityId === "kw:empower:0",
  );
  expect(intent).toBeDefined();
  return game.apply(intent!);
}

function costOf(game: Game, defId: string) {
  const card = game.state.players.p1.hand.find((id) => game.state.cards[id]!.defId === defId)!;
  return prospectiveCost(game.state, "p1", card, game.defs[defId]!, game.defs, DEFAULT_RULES);
}

describe("Applied Researchers: [Empower] [3]. [Empowered][>] Your spells cost [1][A] less, to a minimum of [1].", () => {
  it("is registered with Empower [3] and the spell cost discounts", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Applied Researchers")).toBe(true);
    expect(CARD_SCRIPTS["Applied Researchers"]!.keywords).toMatchObject([
      { id: "empower", value: { energy: 3 } },
      { id: "empowered" },
    ]);
  });

  it("discounts spells by 1 Energy and 1 Power only while Empowered, keeping Energy at 1 or more", () => {
    const game = makeGame(
      {
        p1: {
          base: [researchers.id],
          hand: [costlySpell.id, cheapSpell.id, costlyUnit.id],
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", researchers.id);
    expect(costOf(game, costlySpell.id)).toMatchObject({ energy: 3, power: ["calm"] });
    expect(costOf(game, cheapSpell.id)).toMatchObject({ energy: 1, power: [] });
    expect(costOf(game, costlyUnit.id)).toMatchObject({ energy: 3, power: [] });

    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    empower(game, unit!);
    resolveAll(game);
    expect(game.state.cards[unit!]!.empowered).toBe(true);
    expect(game.state.runePools.p1.energy).toBe(0);

    expect(costOf(game, costlySpell.id)).toMatchObject({ energy: 2, power: [] });
    expect(costOf(game, cheapSpell.id)).toMatchObject({ energy: 1, power: [] });
    expect(costOf(game, costlyUnit.id)).toMatchObject({ energy: 3, power: [] });
  });

  it("lets a spell be played paying the discounted cost", () => {
    const game = makeGame(
      {
        p1: { base: [researchers.id], hand: [costlySpell.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", researchers.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 3));
    empower(game, unit!);
    resolveAll(game);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    game.play(costlySpell.id);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "trash", costlySpell.id)).toHaveLength(1);
  });

  it("cannot be Empowered without 3 Energy", () => {
    const game = makeGame({ p1: { base: [researchers.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", researchers.id);
    game.edit((draft) => void (draft.runePools.p1.energy = 2));
    expect(rejectionOf(() => activate(game, unit!)).code).toBe("cannot_pay_cost");
  });
});
