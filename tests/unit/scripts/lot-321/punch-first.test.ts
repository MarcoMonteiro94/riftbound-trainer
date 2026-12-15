import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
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
  settle,
  type Game,
} from "./helpers";

const punch = free("Punch First");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(punch, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Punch First: [Action]. Give a unit +5 Might this turn.", () => {
  it("is registered with Action timing, a unit choice and +5 Might this turn", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Punch First")).toBe(true);
    expect(CARD_SCRIPTS["Punch First"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "unit" },
        { kind: "giveMight", target: { bound: "unit" }, amount: 5, duration: "thisTurn" },
      ],
    });
    expect(def("Punch First").keywords).toEqual([{ id: "action" }]);
  });

  it("gives a chosen unit (friendly or enemy) +5 Might this turn", () => {
    const game = makeGame(
      { p1: { hand: [punch.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [mine] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(punch.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(9);
    expect(mightOf(game, mine!)).toBe(4);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(mightOf(game, enemy!)).toBe(4);
  });

  it("cannot be played on the opponent's turn without Reaction", () => {
    const game = makeGame({ p1: { hand: [punch.id], base: [sergeant.id] } }, defs);
    opponentsTurn(game);
    expect(rejectionOf(() => game.play(punch.id, { seat: "p1" })).code).toBe("invalid_timing");
  });

  it("rejects a play with no unit on the board", () => {
    const game = makeGame({ p1: { hand: [punch.id] } }, defs);
    expect(rejectionOf(() => game.play(punch.id)).code).toBe("no_legal_targets");
  });
});
