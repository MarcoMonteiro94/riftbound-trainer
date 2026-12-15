import { describe, expect, it } from "vitest";
import { findCatalogCard, hasRulesScript, cardRulesSupport } from "@/lib/sim/cards";
import { legalIntents, type CardDefinition, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, type Game } from "../lot-317/helpers";

const irelia = free("Irelia - Graceful");

const spell = (
  id: string,
  energyCost: number,
  powerCost: readonly ("chaos" | "fury")[] = [],
): CardDefinition => ({
  id,
  name: id,
  type: "spell",
  domains: ["chaos"],
  energyCost,
  powerCost,
  tags: [],
  effect: {
    kind: "sequence",
    steps: [{ kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" }],
  },
});

const bolt = spell("bolt-test", 2, ["chaos"]);
const boltNoPower = spell("bolt-no-power-test", 2, []);
const boltEnemy: CardDefinition = {
  ...spell("bolt-enemy-test", 2, ["chaos"]),
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "t",
      },
    ],
  },
};

const ally: CardDefinition = {
  id: "ally-test",
  name: "Ally Test",
  type: "unit",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};

const gearWithAbility: CardDefinition = {
  id: "gear-ability-test",
  name: "Gear Ability Test",
  type: "gear",
  domains: ["chaos"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [
    {
      id: "zap",
      kind: "activated",
      cost: { energy: 1 },
      effect: {
        kind: "sequence",
        steps: [{ kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" }],
      },
    },
  ],
};

const defs = defsOf(irelia, bolt, boltNoPower, boltEnemy, ally, gearWithAbility);

function rejectionOf(run: () => unknown): string | null {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && "code" in error) return String((error as { code: unknown }).code);
  }
  return null;
}

function pool(game: Game, seat: "p1" | "p2", energy: number, chaos = 0) {
  game.edit((draft) => {
    draft.runePools[seat].energy = energy;
    draft.runePools[seat].power.chaos = chaos;
  });
}

function chooseComponent(game: Game, answer: "Energy" | "Power") {
  expect(game.state.pendingDecision).toMatchObject({
    kind: "chooseCostComponent",
    options: ["Energy", "Power"],
  });
  game.decide(answer);
}

describe("Irelia - Graceful: Your spells that choose me cost 1 Energy or 1 Power less.", () => {
  it("is registered, Trainer-ready, with the choosing-target cost modifier", () => {
    expect(hasRulesScript("Irelia - Graceful")).toBe(true);
    expect(cardRulesSupport(findCatalogCard("Irelia - Graceful")!)).toBe(true);
    expect(CARD_SCRIPTS["Irelia - Graceful"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            choosesSource: true,
            sourceType: "spell",
            discount: { component: "either", amount: 1 },
          },
        },
      ],
    });
  });

  it("lets the controller choose 1 Power less when the spell chooses Irelia", () => {
    const game = makeGame({ p1: { base: [irelia.id], hand: [bolt.id] } }, defs);
    pool(game, "p1", 2, 1);
    game.play(bolt.id);
    chooseComponent(game, "Power");
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { chaos: 1 } });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", bolt.id)).toHaveLength(1);
  });

  it("lets the controller choose 1 Energy less instead", () => {
    const game = makeGame({ p1: { base: [irelia.id], hand: [bolt.id] } }, defs);
    pool(game, "p1", 2, 1);
    game.play(bolt.id);
    chooseComponent(game, "Energy");
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
    resolveAll(game);
  });

  it("charges full price when the spell chooses another unit", () => {
    const game = makeGame({ p1: { base: [irelia.id, ally.id], hand: [bolt.id] } }, defs);
    pool(game, "p1", 2, 1);
    game.play(bolt.id);
    const decision = game.state.pendingDecision!;
    expect(decision.kind).toBe("chooseObjects");
    const other = (decision.options as CardInstanceId[]).find(
      (id) => game.state.cards[id]!.defId === ally.id,
    )!;
    game.decide([other]);
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.chaos ?? 0).toBe(0);
    resolveAll(game);
  });

  it("rejects full price when only the discounted cost is affordable and another unit is chosen", () => {
    const game = makeGame({ p1: { base: [irelia.id, ally.id], hand: [bolt.id] } }, defs);
    pool(game, "p1", 1, 1);
    game.play(bolt.id);
    const decision = game.state.pendingDecision!;
    const other = (decision.options as CardInstanceId[]).find(
      (id) => game.state.cards[id]!.defId === ally.id,
    )!;
    expect(rejectionOf(() => game.decide([other]))).toBe("cannot_pay_cost");
  });

  it("offers a discounted-only play through legalIntents and pays after the choice", () => {
    const game = makeGame({ p1: { base: [irelia.id], hand: [boltNoPower.id] } }, defs);
    pool(game, "p1", 1);
    const intent = game.state.players.p1.hand[0]!;
    const legal = legalIntents(game.state, "p1", game.defs).find(
      (candidate) => candidate.type === "playCard" && candidate.cardId === intent,
    );
    expect(legal).toBeDefined();
    game.apply(legal!);
    chooseComponent(game, "Energy");
    expect(game.state.runePools.p1.energy).toBe(0);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", boltNoPower.id)).toHaveLength(1);
  });

  it("rejects the choice that leaves the spell unpayable", () => {
    const game = makeGame({ p1: { base: [irelia.id], hand: [boltNoPower.id] } }, defs);
    pool(game, "p1", 1);
    game.play(boltNoPower.id);
    expect(rejectionOf(() => chooseComponent(game, "Power"))).toBe("cannot_pay_cost");
  });

  it("does not discount the opponent's spell choosing Irelia", () => {
    const game = makeGame({ p1: { base: [irelia.id] }, p2: { hand: [boltNoPower.id] } }, defs);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    pool(game, "p2", 2);
    game.play(boltNoPower.id, { seat: "p2" });
    expect(game.state.pendingDecision).toBeNull();
    expect(game.state.runePools.p2.energy).toBe(0);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", boltNoPower.id)).toHaveLength(1);
  });

  it("does not discount an ability that chooses Irelia", () => {
    const game = makeGame({ p1: { base: [irelia.id, gearWithAbility.id] } }, defs);
    const sourceId = namedIn(game, "p1", "base", gearWithAbility.id)[0]!;
    pool(game, "p1", 1);
    game.apply({ type: "activateAbility", seat: "p1", sourceId, abilityId: "zap" });
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
  });

  it("rejects a spell whose target filter has no legal target, without spending", () => {
    const game = makeGame({ p1: { base: [irelia.id], hand: [boltEnemy.id] } }, defs);
    pool(game, "p1", 2, 1);
    expect(rejectionOf(() => game.play(boltEnemy.id))).toBe("no_legal_targets");
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.runePools.p1.power.chaos).toBe(1);
  });
});
