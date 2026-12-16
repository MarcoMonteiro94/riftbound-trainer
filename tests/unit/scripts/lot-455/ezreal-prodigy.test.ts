import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const ezreal = def("Ezreal - Prodigy");
const poro = free("Daring Poro");

const accelerated: CardDefinition = {
  id: "accelerated-test",
  name: "Accelerated Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  keywords: [{ id: "accelerate" }],
};

const taxed: CardDefinition = {
  id: "taxed-test",
  name: "Taxed Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  additionalCosts: [{ id: "toll", optional: true, cost: { energy: 2 } }],
};

const mandatory: CardDefinition = {
  id: "mandatory-test",
  name: "Mandatory Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  additionalCosts: [{ id: "toll", cost: { energy: 1 } }],
};

const repeated: CardDefinition = {
  id: "repeated-test",
  name: "Repeated Test",
  type: "spell",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: { kind: "gainXp", amount: 1 },
};

const defs = defsOf(ezreal, poro, accelerated, taxed, mandatory, repeated);

describe("Ezreal - Prodigy: discard 1 then draw 2; optional additional costs cost [1] or [rainbow] less.", () => {
  it("is registered with the play trigger and the optional-additional discount", () => {
    expect(CARD_SCRIPTS["Ezreal - Prodigy"]!.abilities).toMatchObject([
      {
        id: "onPlayDiscardThenDraw",
        kind: "triggered",
        trigger: { event: "cardPlayed", filter: { self: true } },
        effect: {
          kind: "sequence",
          steps: [
            { kind: "discard", amount: 1 },
            { kind: "draw", amount: 2 },
          ],
        },
      },
      {
        id: "optionalAdditionalCostsCostLess",
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: {
              kind: "modifyCost",
              appliesTo: "optionalAdditional",
              discount: { component: "either", amount: 1 },
            },
          },
        ],
      },
    ]);
  });

  it("discards 1 and draws 2 when played", () => {
    const game = makeGame(
      {
        p1: {
          hand: [ezreal.id, poro.id],
          base: [],
          mainDeck: [poro.id, poro.id, poro.id],
        },
      },
      defs,
    );
    setPool(game, 4, { chaos: 1 });
    game.play(ezreal.id);
    resolveAll(game);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        const options = decision.options as string[];
        return [options[0]!];
      }
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(2);
  });

  it("reduces Accelerate by [1] when its controller chooses Energy", () => {
    const game = makeGame({ p1: { hand: [accelerated.id], base: [ezreal.id] } }, defs);
    setPool(game, 2, { body: 2 });
    game.play(accelerated.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "chooseCostComponent",
      options: ["Energy", "Power"],
    });
    game.decide("Energy");
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(1);
    const [unit] = namedIn(game, "p1", "base", accelerated.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("reduces Accelerate by [rainbow] when its controller chooses Power", () => {
    const game = makeGame({ p1: { hand: [accelerated.id], base: [ezreal.id] } }, defs);
    setPool(game, 2, { body: 2 });
    game.play(accelerated.id);
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseCostComponent" });
    game.decide("Power");
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(2);
    const [unit] = namedIn(game, "p1", "base", accelerated.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(false);
  });

  it("does not ask a component when the optional cost is declined", () => {
    const game = makeGame({ p1: { hand: [accelerated.id], base: [ezreal.id] } }, defs);
    setPool(game, 2, { body: 2 });
    game.play(accelerated.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(false);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(game.state.runePools.p1.power.body ?? 0).toBe(2);
    const [unit] = namedIn(game, "p1", "base", accelerated.id);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
  });

  it("reduces an optional printed additional cost and makes it affordable only when Energy is chosen", () => {
    const game = makeGame({ p1: { hand: [taxed.id], base: [ezreal.id] } }, defs);
    setPool(game, 1);
    game.play(taxed.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseCostComponent" });
    expect(rejectionOf(() => game.decide("Power")).code).toBe("cannot_pay_cost");
    game.decide("Energy");
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", taxed.id)).toHaveLength(1);
  });

  it("does not reduce mandatory additional costs or the card's base cost", () => {
    const game = makeGame({ p1: { hand: [mandatory.id], base: [ezreal.id] } }, defs);
    setPool(game, 1);
    game.play(mandatory.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(namedIn(game, "p1", "base", mandatory.id)).toHaveLength(1);
  });

  it("reduces a [Repeat] optional additional cost by [1] or [rainbow]", () => {
    const game = makeGame({ p1: { hand: [repeated.id], base: [ezreal.id] } }, defs);
    setPool(game, 1);
    game.play(repeated.id);
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { keyword: "repeat" },
    });
    game.decide(true);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseCostComponent" });
    game.decide("Energy");
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.players.p1.xp).toBe(2);
  });

  it("does not reduce the opponent's optional additional costs", () => {
    const game = makeGame({ p1: { base: [ezreal.id] }, p2: { hand: [accelerated.id] } }, defs);
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    setPool(game, 2, { body: 1 }, "p2");
    game.play(accelerated.id, { seat: "p2" });
    expect(game.state.pendingDecision).toMatchObject({
      kind: "yesNo",
      params: { cost: { energy: 1, power: ["C"] } },
    });
    game.decide(true);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.runePools.p2.energy).toBe(1);
    expect(game.state.runePools.p2.power.body ?? 0).toBe(0);
  });

  it("is deterministic", () => {
    const run = () => {
      const game = makeGame({ p1: { hand: [accelerated.id], base: [ezreal.id] } }, defs);
      setPool(game, 2, { body: 2 });
      game.play(accelerated.id);
      game.decide(true);
      game.decide("Energy");
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
