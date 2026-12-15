import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  driveWith,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const centaur = free("Spectral Centaur");
const poro = free("Daring Poro");
const vengeance = free("Vengeance");
const gust = free("Gust");
const defs = defsOf(centaur, poro, vengeance, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function killWith(game: Game, target: string) {
  game.play(vengeance.id);
  driveWith(game, (decision) => {
    if (decision.kind === "chooseObjects") return [target];
    throw new Error(`Unexpected decision ${decision.kind}`);
  });
}

describe("Spectral Centaur: When another friendly unit dies, give me +2 Might this turn.", () => {
  it("is registered with the other-friendly-death trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Spectral Centaur")).toBe(true);
    expect(CARD_SCRIPTS["Spectral Centaur"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "friendly", not: { self: true } },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    });
  });

  it("gives itself +2 Might this turn when another friendly unit dies", () => {
    const game = makeGame(
      {
        p1: { base: [centaur.id, poro.id], hand: [vengeance.id, vengeance.id] },
        p2: { base: [poro.id] },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", centaur.id);
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    expect(mightOf(game, self!)).toBe(5);
    killWith(game, friendly!);
    expect(mightOf(game, self!)).toBe(7);

    killWith(game, enemy!);
    expect(mightOf(game, self!)).toBe(7);
  });

  it("does not trigger when an enemy unit dies", () => {
    const game = makeGame(
      { p1: { base: [centaur.id], hand: [vengeance.id] }, p2: { base: [poro.id] } },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", centaur.id);
    const [enemy] = namedIn(game, "p2", "base", poro.id);
    killWith(game, enemy!);
    expect(mightOf(game, self!)).toBe(5);
  });

  it("does not trigger when it dies itself", () => {
    const game = makeGame(
      { p1: { base: [centaur.id], hand: [vengeance.id] } },
      defsOf(centaur, vengeance),
    );
    const [self] = namedIn(game, "p1", "base", centaur.id);
    killWith(game, self!);
    expect(namedIn(game, "p1", "trash", centaur.id)).toHaveLength(1);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("the +2 Might lasts only this turn", () => {
    const game = makeGame(
      {
        p1: {
          base: [centaur.id, poro.id],
          hand: [vengeance.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
        p2: { base: [poro.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
    );
    const [self] = namedIn(game, "p1", "base", centaur.id);
    const [friendly] = namedIn(game, "p1", "base", poro.id);
    killWith(game, friendly!);
    expect(mightOf(game, self!)).toBe(7);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(mightOf(game, self!)).toBe(5);
  });
});
