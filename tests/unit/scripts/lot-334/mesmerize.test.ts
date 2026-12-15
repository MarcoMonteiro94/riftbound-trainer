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
  type Game,
} from "./helpers";

const mesmerize = free("Mesmerize");
const poro = free("Daring Poro");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(mesmerize, poro, sergeant);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

describe("Mesmerize: [Reaction]. Choose one — Return a friendly unit to its owner's hand. / Give an enemy unit -2 Might this turn.", () => {
  it("is registered with the printed Reaction timing and the two modes", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Mesmerize")).toBe(true);
    expect(def("Mesmerize").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Mesmerize"]!.effect).toMatchObject({
      kind: "chooseMode",
      count: 1,
      modes: [
        {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit", controller: "friendly" }, bind: "unit" },
            { kind: "returnToHand", target: { bound: "unit" } },
          ],
        },
        {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "unit", controller: "enemy" }, bind: "unit" },
            {
              kind: "giveMight",
              target: { bound: "unit" },
              amount: -2,
              duration: "thisTurn",
            },
          ],
        },
      ],
    });
  });

  it("mode 0 returns only a friendly unit to its owner's hand", () => {
    const game = makeGame(
      {
        p1: { hand: [mesmerize.id], base: [poro.id, poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [ally, otherAlly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    game.play(mesmerize.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["0"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([ally!, otherAlly!].sort());
    expect(options).not.toContain(enemy);
    expect(rejectionOf(() => game.decide([enemy!])).code).toBe("invalid_intent");
    game.decide([ally!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", poro.id)).toEqual([otherAlly!]);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([enemy]);
  });

  it("mode 1 gives an enemy unit -2 Might this turn and never targets a friendly unit", () => {
    const game = makeGame(
      {
        p1: { hand: [mesmerize.id], base: [poro.id] },
        p2: { base: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", poro.id);
    const [enemy, otherEnemy] = namedIn(game, "p2", "base", sergeant.id);
    const before = mightOf(game, enemy!);
    const otherBefore = mightOf(game, otherEnemy!);
    game.play(mesmerize.id);
    game.decide(["1"]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([enemy!, otherEnemy!].sort());
    expect(options).not.toContain(ally);
    expect(rejectionOf(() => game.decide([ally!])).code).toBe("invalid_intent");
    game.decide([enemy!]);
    resolveAll(game);
    expect(mightOf(game, enemy!)).toBe(before - 2);
    expect(mightOf(game, otherEnemy!)).toBe(otherBefore);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([enemy, otherEnemy]);
  });

  it("is a Reaction castable on the opponent's turn", () => {
    const game = makeGame(
      { p1: { hand: [mesmerize.id], base: [poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    opponentsTurn(game);
    game.play(mesmerize.id, { seat: "p1" });
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseMode", seat: "p1" });
    game.decide(["0"]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
  });
});
