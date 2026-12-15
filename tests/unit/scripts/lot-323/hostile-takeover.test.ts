import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const spell = free("Hostile Takeover");
const unit = free("Vanguard Sergeant");
const defs = defsOf(spell, unit);

function playTakeover(game: Game) {
  game.play(spell.id);
  expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
  return [...(game.state.pendingDecision!.options as string[])];
}

describe("Hostile Takeover: [Hidden]. Take control of an enemy unit at a battlefield. Ready it. Lose control and recall it at end of turn.", () => {
  it("is registered with Hidden, gainControl this turn and a delayed recall", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Hostile Takeover")).toBe(true);
    expect(CARD_SCRIPTS["Hostile Takeover"]!.keywords).toEqual([{ id: "hidden" }]);
    expect(CARD_SCRIPTS["Hostile Takeover"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: "unit", controller: "enemy", location: "battlefield" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "gainControl", target: { bound: "target" }, duration: "thisTurn" },
        { kind: "ready", target: { bound: "target" } },
        { kind: "createDelayed" },
      ],
    });
  });

  it("takes control of an enemy unit at a battlefield, readies it, and returns it to its owner's base at end of turn", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [unit.id] },
        p2: { base: [unit.id, unit.id, unit.id] },
      },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", unit.id);
    const [target, otherEnemy, atBase] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p1", [target!]);
    placeAt(game, 1, "p1", [otherEnemy!]);
    game.edit((draft) => {
      draft.cards[target!]!.exhausted = true;
    });
    const options = playTakeover(game);
    expect([...options].sort()).toEqual([target!, otherEnemy!].sort());
    expect(options).not.toContain(mine);
    expect(options).not.toContain(atBase);
    game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[target!]!.controller).toBe("p1");
    expect(game.state.cards[target!]!.exhausted).toBe(false);

    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    resolveAll(game);
    expect(game.state.cards[target!]!.controller).toBe("p2");
    expect(game.state.players.p2.base).toContain(target!);
    expect(game.state.players.p1.base).not.toContain(target!);
    expect(game.state.battlefields[0]!.units).not.toContain(target!);
  });

  it("rejects with no enemy unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [unit.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        { p1: { hand: [spell.id] }, p2: { base: [unit.id, unit.id, unit.id] } },
        defs,
      );
      const [target, otherEnemy, atBase] = namedIn(game, "p2", "base", unit.id);
      placeAt(game, 0, "p1", [target!]);
      placeAt(game, 1, "p1", [otherEnemy!]);
      const options = playTakeover(game);
      expect([...options].sort()).toEqual([target!, otherEnemy!].sort());
      game.decide([target!]);
      resolveAll(game);
      game.apply({ type: "endTurn", seat: "p1" });
      settle(game);
      resolveAll(game);
      void atBase;
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
