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
  optionsOf,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const dance = free("Defiant Dance");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(dance, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Defiant Dance: [Reaction]. Give a unit +2 Might this turn and another unit -2 Might this turn.", () => {
  it("is registered with Reaction timing and two distinct unit choices", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Defiant Dance")).toBe(true);
    expect(CARD_SCRIPTS["Defiant Dance"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", bind: "boosted" },
        { kind: "giveMight", target: { bound: "boosted" }, amount: 2, duration: "thisTurn" },
        { kind: "choose", bind: "weakened" },
        { kind: "giveMight", target: { bound: "weakened" }, amount: -2, duration: "thisTurn" },
      ],
    });
    expect(def("Defiant Dance").keywords).toEqual([{ id: "reaction" }]);
  });

  function staged() {
    const game = makeGame(
      {
        p1: { hand: [dance.id], base: [sergeant.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [first, second] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    return { game, first: first!, second: second!, enemy: enemy! };
  }

  it("gives +2 and another unit -2 this turn, then the Might returns at end of turn", () => {
    const { game, first, second, enemy } = staged();
    game.play(dance.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(optionsOf(game)).toEqual(expect.arrayContaining([first, second, enemy]));
    game.decide([first]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect(optionsOf(game)).not.toContain(first);
    game.decide([enemy]);
    resolveAll(game);
    expect(mightOf(game, first)).toBe(6);
    expect(mightOf(game, enemy)).toBe(2);
    expect(mightOf(game, second)).toBe(4);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    expect(mightOf(game, first)).toBe(4);
    expect(mightOf(game, enemy)).toBe(4);
  });

  it("is playable on the opponent's turn with Reaction", () => {
    const { game, first, second } = staged();
    opponentsTurn(game);
    game.play(dance.id, { seat: "p1" });
    game.decide([first]);
    game.decide([second]);
    resolveAll(game);
    expect(mightOf(game, first)).toBe(6);
    expect(mightOf(game, second)).toBe(2);
  });

  it("rejects a play with fewer than two units on the board", () => {
    const game = makeGame({ p1: { hand: [dance.id], base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(dance.id)).code).toBe("no_legal_targets");
  });
});
