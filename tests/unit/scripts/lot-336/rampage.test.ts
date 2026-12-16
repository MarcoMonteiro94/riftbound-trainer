import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  answer,
  def,
  defsOf,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  setPool,
} from "./helpers";

const rampage = def("Rampage");
const friendly: CardDefinition = {
  id: "friendly-3",
  name: "Friendly Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 3,
  tags: [],
};
const enemy: CardDefinition = {
  id: "enemy-4",
  name: "Enemy Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 4,
  tags: [],
};
const defs = defsOf(rampage, friendly, enemy);

function stage(options: { pay: boolean | null; withEnemy?: boolean }) {
  const game = makeGame(
    {
      p1: { hand: [rampage.id], base: [friendly.id] },
      p2: { base: options.withEnemy === false ? [] : [enemy.id] },
    },
    defs,
  );
  setPool(game, 3, options.pay === null ? {} : { body: 1 });
  game.play(rampage.id);
  if (options.pay !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    answer(game, options.pay);
  } else {
    expect(game.state.pendingDecision).toBeNull();
  }
  resolveAll(game);
  return game;
}

describe("Rampage: pay [body] as an additional cost; if paid, give the friendly unit +2 Might this turn. They deal damage equal to their Mights to each other.", () => {
  it("is registered with the optional [body] cost and the live Might damage steps", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Rampage")).toBe(true);
    expect(CARD_SCRIPTS["Rampage"]!.additionalCosts).toMatchObject([
      { id: "body", optional: true, cost: { power: ["body"] } },
    ]);
    expect(CARD_SCRIPTS["Rampage"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "friendly" },
        { kind: "choose", bind: "enemy" },
        { kind: "if", condition: { kind: "paidAdditional", id: "body" } },
        {
          kind: "deal",
          target: { bound: "enemy" },
          amount: { live: { mightOf: { bound: "friendly" } } },
        },
        {
          kind: "deal",
          target: { bound: "friendly" },
          amount: { live: { mightOf: { bound: "enemy" } } },
        },
      ],
    });
  });

  it("reads the friendly unit's Might after the +2 (5 instead of 3), killing the 4-Might enemy", () => {
    const game = stage({ pay: true });
    expect(namedIn(game, "p2", "trash", enemy.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", friendly.id)).toHaveLength(1);
    const [survivor] = namedIn(game, "p1", "base", friendly.id);
    expect(game.state.cards[survivor!]!.damage).toBe(4);
    expect(game.state.runePools.p1.power.body).toBe(0);
  });

  it("without paying, deals the printed 3 Might: the enemy survives and the friendly unit dies", () => {
    const game = stage({ pay: false });
    expect(namedIn(game, "p1", "trash", friendly.id)).toHaveLength(1);
    const [survivor] = namedIn(game, "p2", "base", enemy.id);
    expect(game.state.cards[survivor!]!.damage).toBe(3);
    expect(game.state.runePools.p1.power.body).toBe(1);
  });

  it("does not offer the additional cost when [body] cannot be paid", () => {
    const game = stage({ pay: null });
    expect(namedIn(game, "p1", "trash", friendly.id)).toHaveLength(1);
    const [survivor] = namedIn(game, "p2", "base", enemy.id);
    expect(game.state.cards[survivor!]!.damage).toBe(3);
  });

  it("rejects when there is no enemy unit to choose", () => {
    const game = makeGame({ p1: { hand: [rampage.id], base: [friendly.id] } }, defs);
    setPool(game, 3, { body: 1 });
    expect(rejectionOf(() => game.play(rampage.id)).code).toBe("no_legal_targets");
  });

  it("is deterministic across replays", () => {
    const run = () => hashState(stage({ pay: true }).state);
    expect(run()).toBe(run());
  });
});
