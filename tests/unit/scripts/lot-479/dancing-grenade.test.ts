import { describe, expect, it } from "vitest";
import type { CardDefinition, CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  makeGame,
  namedIn,
  rejectionOf,
  setPool,
  type Game,
} from "./helpers";

const grenade = def("Dancing Grenade");
const dummy: CardDefinition = {
  id: "dummy-unit",
  name: "Dummy Unit",
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 30,
  tags: [],
};
const defs = defsOf(grenade, dummy);

function castAt(
  game: Game,
  target: CardInstanceId,
  decide: (kind: string, seat: string) => unknown,
) {
  game.play(grenade.id);
  const seen: string[] = [];
  driveWith(game, (decision) => {
    seen.push(`${decision.kind}:${decision.seat}`);
    return decide(decision.kind, decision.seat);
  });
  void target;
  return seen;
}

describe("Dancing Grenade: Deal 2 to a unit. Its controller may play this spell again for [rainbow]. If they do, this deals 1 additional Bonus Damage for each time this spell has dealt damage this turn.", () => {
  it("is registered with the target, dynamic Bonus Damage and play-again cost", () => {
    expect(CARD_SCRIPTS["Dancing Grenade"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        {
          kind: "deal",
          target: { bound: "target" },
          amount: 2,
          bonus: { dealtDamageThisTurn: "self" },
        },
        {
          kind: "playAgain",
          player: { controllerOf: { bound: "target" } },
          cost: { power: ["A"] },
        },
      ],
    });
  });

  it("offers the target's controller to play it again for [rainbow] and scales the Bonus Damage", () => {
    const game = makeGame(
      {
        p1: { hand: [grenade.id] },
        p2: { base: [dummy.id, dummy.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", dummy.id);
    setPool(game, 2, { fury: 1 });
    setPool(game, 0, { body: 2 }, "p2");

    const seen = castAt(game, target!, (kind) => {
      if (kind === "chooseObjects") return [target!];
      if (kind === "yesNo") return game.state.cards[target!]!.damage === 2;
      throw new Error(`Unexpected decision ${kind}`);
    });

    expect(seen).toEqual(["chooseObjects:p1", "yesNo:p2", "chooseObjects:p2", "yesNo:p2"]);
    expect(game.state.cards[target!]!.damage).toBe(5);
    expect(game.state.runePools.p2.power.body).toBe(1);
    expect(game.state.runePools.p1).toMatchObject({ energy: 0, power: { fury: 0 } });
    expect(namedIn(game, "p1", "trash", grenade.id)).toHaveLength(1);
  });

  it("declining keeps the Power and deals only 2", () => {
    const game = makeGame({ p1: { hand: [grenade.id] }, p2: { base: [dummy.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", dummy.id);
    setPool(game, 2, { fury: 1 });
    setPool(game, 0, { mind: 1 }, "p2");
    const seen = castAt(game, target!, (kind) => {
      if (kind === "yesNo") return false;
      throw new Error(`Unexpected decision ${kind}`);
    });
    expect(seen).toEqual(["yesNo:p2"]);
    expect(game.state.cards[target!]!.damage).toBe(2);
    expect(game.state.runePools.p2.power.mind).toBe(1);
  });

  it("does not ask when the target's controller cannot pay the Power", () => {
    const game = makeGame({ p1: { hand: [grenade.id] }, p2: { base: [dummy.id] } }, defs);
    const [target] = namedIn(game, "p2", "base", dummy.id);
    setPool(game, 2, { fury: 1 });
    setPool(game, 0, {}, "p2");
    const seen = castAt(game, target!, () => {
      throw new Error("No decision expected");
    });
    expect(seen).toEqual([]);
    expect(game.state.cards[target!]!.damage).toBe(2);
    expect(namedIn(game, "p1", "trash", grenade.id)).toHaveLength(1);
  });

  it("uses the controller of a friendly target, not the opponent, to pay for playing it again", () => {
    const game = makeGame({ p1: { hand: [grenade.id], base: [dummy.id, dummy.id] }, p2: {} }, defs);
    const [target] = namedIn(game, "p1", "base", dummy.id);
    setPool(game, 2, { fury: 1, body: 2 });
    setPool(game, 0, { body: 1 }, "p2");
    const seen = castAt(game, target!, (kind) => {
      if (kind === "yesNo") return true;
      if (kind === "chooseObjects") return [target!];
      throw new Error(`Unexpected decision ${kind}`);
    });
    expect(seen.filter((entry) => entry === "yesNo:p1")).toHaveLength(2);
    expect(game.state.cards[target!]!.damage).toBe(9);
    expect(game.state.runePools.p1.power.body).toBe(0);
    expect(game.state.runePools.p2.power.body).toBe(1);
  });

  it("rejects playing it with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [grenade.id] } }, defs);
    setPool(game, 2, { fury: 1 });
    const error = rejectionOf(() => game.play(grenade.id));
    expect(error.code).toBe("no_legal_targets");
  });
});
