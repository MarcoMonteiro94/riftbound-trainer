import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, mightForReference } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  opponentsTurn,
  rejectionOf,
  settle,
  type Game,
} from "./helpers";

const eclipse = free("Eclipse");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(eclipse, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);
const effectiveMight = (game: Game, id: string) =>
  mightForReference(game.state, game.defs, id as never, providers);

function castEclipse(game: Game, target: string, recycle: boolean) {
  game.play(eclipse.id, { seat: "p1" });
  const decisions: string[] = [];
  driveWith(game, (decision) => {
    decisions.push(decision.kind);
    if (decision.kind === "chooseObjects") {
      const options = decision.options as readonly string[];
      if (options.includes(target)) return [target];
      return recycle ? [options[0]!] : [];
    }
    if (decision.kind === "orderItems") return decision.options as string[];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
  return decisions;
}

describe("Eclipse: [Reaction]. Give a unit -4 Might this turn. [Predict].", () => {
  it("is registered with the Reaction timing, -4 Might and Predict 1", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Eclipse")).toBe(true);
    expect(def("Eclipse").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Eclipse"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "giveMight", target: { bound: "target" }, amount: -4, duration: "thisTurn" },
        { kind: "predict", amount: 1 },
      ],
    });
  });

  it("gives -4 Might this turn and predicts 1", () => {
    const game = makeGame(
      {
        p1: { hand: [eclipse.id], base: [sergeant.id], mainDeck: [sergeant.id, gust.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    const top = game.state.players.p1.mainDeck[0]!;
    const decisions = castEclipse(game, unit!, false);
    expect(decisions.filter((kind) => kind === "chooseObjects")).toHaveLength(2);
    expect(mightOf(game, unit!)).toBe(0);
    expect(game.state.players.p1.mainDeck[0]).toBe(top);
  });

  it("can be played as a Reaction during the opponent's turn and recycles the predicted card", () => {
    const game = makeGame(
      {
        p1: { hand: [eclipse.id], mainDeck: [sergeant.id, gust.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    const top = game.state.players.p1.mainDeck[0]!;
    opponentsTurn(game);
    castEclipse(game, unit!, true);
    expect(mightOf(game, unit!)).toBe(0);
    expect(game.state.players.p1.mainDeck[0]).not.toBe(top);
    expect(namedIn(game, "p1", "mainDeck", sergeant.id)).toHaveLength(1);
  });

  it("returns Might to normal at end of turn", () => {
    const game = makeGame(
      {
        p1: {
          hand: [eclipse.id],
          mainDeck: [sergeant.id, gust.id, gust.id, gust.id],
        },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    castEclipse(game, unit!, false);
    expect(effectiveMight(game, unit!)).toBe(0);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("cannot be played without a unit", () => {
    const game = makeGame({ p1: { hand: [eclipse.id] } }, defs);
    expect(rejectionOf(() => game.play(eclipse.id)).code).toBe("no_legal_targets");
  });
});
