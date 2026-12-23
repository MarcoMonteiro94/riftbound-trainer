import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  dummy,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  rejectionOf,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const temptation = free("Temptation");
const ally = dummy("temptation-ally", 2);
const enemyA = dummy("temptation-a", 2);
const enemyB = dummy("temptation-b", 2);
const enemyC = dummy("temptation-c", 2);
const defs = defsOf(temptation, ally, enemyA, enemyB, enemyC);

function driveDestinations(game: Game, picks: readonly (readonly CardInstanceId[])[]) {
  const queue = [...picks];
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") {
      const next = queue.shift();
      if (next !== undefined) return [...next];
      return [decision.options[0] as CardInstanceId];
    }
    if (decision.kind === "yesNo") return false;
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  expect(queue).toEqual([]);
}

describe("Temptation: [Repeat] [2]. Move an enemy unit to a location where there's a unit with the same controller.", () => {
  it("is registered with Repeat [2] and the enemy-unit choices", () => {
    expect(CARD_SCRIPTS["Temptation"]!.keywords).toEqual([{ id: "repeat", value: { energy: 2 } }]);
    expect(CARD_SCRIPTS["Temptation"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy" },
          count: { exact: 1 },
          bind: "enemy",
        },
        {
          kind: "choose",
          filter: {
            type: "unit",
            controller: "enemy",
            not: { atLocationOf: { bound: "enemy" } },
          },
          count: { exact: 1 },
          when: "resolution",
          bind: "destinationUnit",
        },
        {
          kind: "move",
          units: { bound: "enemy" },
          to: { locationOf: { bound: "destinationUnit" } },
        },
      ],
    });
  });

  it("moves an enemy unit to a battlefield where another enemy unit is", () => {
    const game = makeGame(
      {
        p1: { hand: [temptation.id], base: [ally.id] },
        p2: { base: [enemyA.id, enemyB.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", enemyA.id);
    const [anchor] = namedIn(game, "p2", "base", enemyB.id);
    const [friendly] = namedIn(game, "p1", "base", ally.id);
    placeAt(game, 0, "p2", [anchor!]);
    game.play(temptation.id);
    expect([...optionsOf(game)].sort()).toEqual([target!, anchor!].sort());
    expect(optionsOf(game)).not.toContain(friendly);
    game.decide([target!]);
    driveDestinations(game, []);
    expect(game.state.battlefields[0]!.units).toEqual([anchor!, target!]);
    expect(namedIn(game, "p2", "base", enemyA.id)).toHaveLength(0);
  });

  it("can move an enemy unit to a Base location with another enemy unit", () => {
    const game = makeGame(
      {
        p1: { hand: [temptation.id] },
        p2: { base: [enemyA.id, enemyB.id] },
      },
      defs,
    );
    const [target] = namedIn(game, "p2", "base", enemyA.id);
    const [anchor] = namedIn(game, "p2", "base", enemyB.id);
    placeAt(game, 0, "p2", [target!]);
    game.play(temptation.id);
    expect([...optionsOf(game)].sort()).toEqual([target!, anchor!].sort());
    game.decide([target!]);
    driveDestinations(game, []);
    expect(namedIn(game, "p2", "base", enemyA.id)).toEqual([target!]);
    expect(game.state.battlefields[0]!.units).toEqual([]);
  });

  it("rejects the play without an enemy unit and does nothing with no valid destination", () => {
    const none = makeGame({ p1: { hand: [temptation.id], base: [ally.id] } }, defs);
    expect(rejectionOf(() => none.play(temptation.id)).code).toBe("no_legal_targets");

    const only = makeGame({ p1: { hand: [temptation.id] }, p2: { base: [enemyA.id] } }, defs);
    only.play(temptation.id);
    // The only target is taken without a decision; there is no destination.
    expect(only.state.pendingDecision).toBeNull();
    resolveAll(only);
    expect(namedIn(only, "p2", "base", enemyA.id)).toHaveLength(1);
    expect(namedIn(only, "p1", "trash", temptation.id)).toHaveLength(1);
  });

  it("paid Repeat moves a second enemy unit with new choices", () => {
    const game = makeGame(
      {
        p1: { hand: [temptation.id] },
        p2: { base: [enemyA.id, enemyB.id, enemyC.id] },
      },
      defs,
    );
    const [a] = namedIn(game, "p2", "base", enemyA.id);
    const [b] = namedIn(game, "p2", "base", enemyB.id);
    const [c] = namedIn(game, "p2", "base", enemyC.id);
    placeAt(game, 0, "p2", [b!]);
    placeAt(game, 1, "p2", [c!]);
    setPool(game, 2);
    game.play(temptation.id);
    expect([...optionsOf(game)].sort()).toEqual([a!, b!, c!].sort());
    game.decide([a!]);
    // [Repeat] is asked after the target and before resolution.
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    // 820.2: the second enemy unit is chosen as it is played; destinations, on resolution.
    game.decide([c!]);
    driveDestinations(game, [[b!], [a!]]);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.battlefields[0]!.units).toEqual([b!, a!, c!]);
    expect(game.state.battlefields[1]!.units).toEqual([]);
  });
});
