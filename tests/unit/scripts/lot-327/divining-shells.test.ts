import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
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

const shells = free("Divining Shells");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(shells, sergeant, gust);
const providers = DEFAULT_RULES.effectProviders;
const mightOf = (game: Game, id: string) => getMight(game.state, game.defs, id as never, providers);

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "killSelfGiveMight",
  });
}

describe("Divining Shells: [Vision]. [Action][>] Kill this, [E]: Give a unit +2 Might this turn.", () => {
  it("is registered with Vision and the Action kill-self ability", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Divining Shells")).toBe(true);
    expect(CARD_SCRIPTS["Divining Shells"]!.keywords).toEqual([{ id: "vision" }]);
    expect(CARD_SCRIPTS["Divining Shells"]!.abilities[0]).toMatchObject({
      kind: "activated",
      keywords: [{ id: "action" }],
      cost: { killSelf: true, exhaustSelf: true },
    });
  });

  it("Vision looks at the top card and may recycle it", () => {
    const game = makeGame(
      { p1: { hand: [shells.id], mainDeck: [gust.id, sergeant.id] }, p2: {} },
      defs,
    );
    const top = game.state.players.p1.mainDeck[0]!;
    game.play(shells.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual([top]);
    game.decide([top]);
    resolveAll(game);
    const deck = game.state.players.p1.mainDeck;
    expect(deck[0]).toBe(namedIn(game, "p1", "mainDeck", sergeant.id)[0]);
    expect(deck.at(-1)).toBe(namedIn(game, "p1", "mainDeck", gust.id)[0]);
    expect(game.state.players.p1.trash).toHaveLength(0);
    expect(namedIn(game, "p1", "base", shells.id)).toHaveLength(1);
  });

  it("kills itself to give a chosen unit +2 Might this turn", () => {
    const game = makeGame(
      {
        p1: { base: [shells.id, sergeant.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const [gear] = namedIn(game, "p1", "base", shells.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    activate(game, gear!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([ally!, enemy!].sort());
    game.decide([enemy!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", shells.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "trash", shells.id)).toHaveLength(1);
    expect(mightOf(game, enemy!)).toBe(6);
    expect(mightOf(game, ally!)).toBe(4);
  });

  it("is an Action ability, rejects the opponent's turn and stores with no unit", () => {
    const timed = makeGame(
      { p1: { base: [shells.id, sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [gear] = namedIn(timed, "p1", "base", shells.id);
    opponentsTurn(timed);
    expect(rejectionOf(() => activate(timed, gear!)).code).toBe("invalid_timing");

    const empty = makeGame({ p1: { base: [shells.id] }, p2: {} }, defs);
    const [unused] = namedIn(empty, "p1", "base", shells.id);
    expect(rejectionOf(() => activate(empty, unused!)).code).toBe("no_legal_targets");
    expect(namedIn(empty, "p1", "base", shells.id)).toHaveLength(1);
  });
});
