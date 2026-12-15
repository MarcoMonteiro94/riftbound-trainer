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

const spell = free("Moonlight Affliction");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(spell, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);
const effectiveMight = (game: Game, id: string) =>
  mightForReference(game.state, game.defs, id as never, providers);

describe("Moonlight Affliction: [Reaction]. Give a unit -10 Might this turn.", () => {
  it("is registered with the Reaction timing and the -10 Might", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Moonlight Affliction")).toBe(true);
    expect(def("Moonlight Affliction").keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Moonlight Affliction"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
        { kind: "giveMight", target: { bound: "target" }, amount: -10, duration: "thisTurn" },
      ],
    });
  });

  it("gives -10 Might this turn", () => {
    const game = makeGame({ p1: { hand: [spell.id] }, p2: { base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    game.play(spell.id);
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unit!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(mightOf(game, unit!)).toBe(-6);
    expect(effectiveMight(game, unit!)).toBe(0);
  });

  it("can be played as a Reaction during the opponent's turn, and the -10 lasts only this turn", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [unit] = namedIn(game, "p2", "base", sergeant.id);
    opponentsTurn(game);
    game.play(spell.id, { seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") return [unit!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(effectiveMight(game, unit!)).toBe(0);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p1" });
    driveWith(game, (decision) => {
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("cannot be played without a unit", () => {
    const game = makeGame({ p1: { hand: [spell.id] } }, defs);
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
