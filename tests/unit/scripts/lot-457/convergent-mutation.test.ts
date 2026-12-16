import { describe, expect, it } from "vitest";
import { hashState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  mightOf,
  namedIn,
  rejectionOf,
  type Game,
} from "./helpers";

const mutation = free("Convergent Mutation");
const primal = free("Primal Strength");
const weak: CardDefinition = {
  id: "weak-2",
  name: "Weak Test",
  type: "unit",
  domains: ["mind"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
};
const strong: CardDefinition = {
  id: "strong-12",
  name: "Strong Test",
  type: "unit",
  domains: ["mind"],
  energyCost: 0,
  powerCost: [],
  might: 12,
  tags: [],
};
const defs = defsOf(mutation, primal, weak, strong);

/** Casts Convergent Mutation, choosing `target` first and the other friendly unit second. */
function castMutation(first: "weak" | "strong" = "weak") {
  const game = makeGame({ p1: { hand: [mutation.id], base: [weak.id, strong.id] } }, defs);
  const [weakId] = namedIn(game, "p1", "base", weak.id);
  const [strongId] = namedIn(game, "p1", "base", strong.id);
  const target = first === "weak" ? weakId! : strongId!;
  const other = first === "weak" ? strongId! : weakId!;
  game.play(mutation.id);
  driveWith(game, (decision) => {
    if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
    const options = decision.options as readonly string[];
    return [options.includes(target) ? target : other];
  });
  return { game, target, other };
}

describe("Convergent Mutation: Choose a friendly unit. This turn, increase its Might to the Might of another friendly unit.", () => {
  it("is registered with raiseMightTo this turn", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Convergent Mutation")).toBe(true);
    expect(CARD_SCRIPTS["Convergent Mutation"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "target" },
        { kind: "choose", bind: "other" },
        { kind: "raiseMightTo", duration: "thisTurn" },
      ],
    });
  });

  it("raises the chosen unit's Might to the other friendly unit's Might", () => {
    const { game, target, other } = castMutation();
    expect(mightOf(game, target)).toBe(12);
    expect(mightOf(game, other)).toBe(12);
    expect(game.state.effects).toContainEqual(
      expect.objectContaining({
        target,
        duration: "thisTurn",
        op: { kind: "modifyMight", amount: 10 },
      }),
    );
  });

  it("keeps the target's other layers: +7 then raised to 12 leaves both modifiers", () => {
    const game = makeGame(
      { p1: { hand: [primal.id, mutation.id], base: [weak.id, strong.id] } },
      defs,
    );
    const [weakId] = namedIn(game, "p1", "base", weak.id);
    const [strongId] = namedIn(game, "p1", "base", strong.id);
    const choose = (decision: NonNullable<Game["state"]["pendingDecision"]>, first: string) => {
      if (decision.kind !== "chooseObjects") throw new Error(`Unexpected ${decision.kind}`);
      const options = decision.options as readonly string[];
      return [options.includes(first) ? first : options[0]!];
    };
    game.play(primal.id);
    driveWith(game, (decision) => choose(decision, weakId!));
    expect(mightOf(game, weakId!)).toBe(9);
    game.play(mutation.id);
    driveWith(game, (decision) => choose(decision, weakId!));
    expect(mightOf(game, weakId!)).toBe(12);
    const ops = game.state.effects
      .filter((effect) => effect.target === weakId)
      .map((effect) => effect.op);
    expect(ops).toEqual(
      expect.arrayContaining([
        { kind: "modifyMight", amount: 7 },
        { kind: "modifyMight", amount: 3 },
      ]),
    );
    expect(mightOf(game, strongId!)).toBe(12);
  });

  it("never lowers a Might already above the other unit", () => {
    const { game, target } = castMutation("strong");
    expect(mightOf(game, target)).toBe(12);
    expect(game.state.effects.filter((effect) => effect.target === target)).toHaveLength(0);
  });

  it("rejects a play without a second friendly unit", () => {
    const game = makeGame({ p1: { hand: [mutation.id], base: [weak.id] } }, defs);
    expect(rejectionOf(() => game.play(mutation.id)).code).toBe("no_legal_targets");
    const noFriendly = makeGame({ p1: { hand: [mutation.id] } }, defs);
    expect(rejectionOf(() => noFriendly.play(mutation.id)).code).toBe("no_legal_targets");
  });

  it("is deterministic across replays", () => {
    const run = () => hashState(castMutation().game.state);
    expect(run()).toBe(run());
  });
});
