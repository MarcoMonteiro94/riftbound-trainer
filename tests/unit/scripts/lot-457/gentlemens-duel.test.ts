import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, mightOf } from "./helpers";

const duel = free("Gentlemen's Duel");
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
  id: "enemy-5",
  name: "Enemy Test",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 5,
  tags: [],
};
const defs = defsOf(duel, friendly, enemy);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [duel.id], base: [friendly.id] },
      p2: { base: [enemy.id] },
    },
    defs,
  );
  game.play(duel.id);
  resolveAll(game);
  return game;
}

describe("Gentlemen's Duel: Give a friendly unit +3 Might this turn. Then choose an enemy unit. They deal damage equal to their Mights to each other.", () => {
  it("is registered with the live Might damage steps after the +3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Gentlemen's Duel")).toBe(true);
    expect(CARD_SCRIPTS["Gentlemen's Duel"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "friendly" },
        { kind: "choose", bind: "enemy" },
        { kind: "giveMight", target: { bound: "friendly" }, amount: 3, duration: "thisTurn" },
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

  it("uses the +3 Might (6) to kill the 5-Might enemy; the friendly unit survives with 5 damage", () => {
    const game = stage();
    expect(namedIn(game, "p2", "trash", enemy.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", enemy.id)).toHaveLength(0);
    const [survivor] = namedIn(game, "p1", "base", friendly.id);
    expect(game.state.cards[survivor!]!.damage).toBe(5);
    expect(mightOf(game, survivor!)).toBe(6);
  });

  it("rejects a play without a friendly or an enemy unit", () => {
    const noFriendly = makeGame({ p1: { hand: [duel.id] }, p2: { base: [enemy.id] } }, defs);
    expect(rejectionOf(() => noFriendly.play(duel.id)).code).toBe("no_legal_targets");
    const noEnemy = makeGame({ p1: { hand: [duel.id], base: [friendly.id] } }, defs);
    expect(rejectionOf(() => noEnemy.play(duel.id)).code).toBe("no_legal_targets");
  });

  it("is deterministic across replays", () => {
    const run = () => hashState(stage().state);
    expect(run()).toBe(run());
  });
});
