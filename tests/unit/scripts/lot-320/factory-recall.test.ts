import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  resolveAll,
  type Game,
} from "../lot-317/helpers";

const spell = free("Factory Recall");
const gear = free("Cull");
const unit = free("Vanguard Sergeant");
const defs = defsOf(spell, gear, unit);

function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

describe("Factory Recall: [Action]. Return a gear to its owner's hand.", () => {
  it("is registered with the chosen-gear return effect and the printed Action timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Factory Recall")).toBe(true);
    expect(CARD_SCRIPTS["Factory Recall"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "gear" }, count: { exact: 1 } },
        { kind: "returnToHand" },
      ],
    });
    expect(def("Factory Recall").keywords).toEqual([{ id: "action" }]);
  });

  it("returns a gear to its owner's hand, including an opponent's gear", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [gear.id] }, p2: { base: [gear.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", gear.id);
    const [theirs] = namedIn(game, "p2", "base", gear.id);
    game.play(spell.id);
    expect([...optionsOf(game)].sort()).toEqual([mine!, theirs!].sort());
    game.decide([theirs!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "hand", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(0);
    expect(game.state.players.p1.base).toContain(mine);
  });

  it("rejects a play with no gear on the board", () => {
    const game = makeGame({ p1: { hand: [spell.id], base: [unit.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });

  it("is a [Action]: not playable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [spell.id], base: [gear.id] }, p2: { base: [gear.id] } },
      defs,
    );
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(spell.id, { seat: "p1" })).code).toBe("invalid_timing");
  });
});
