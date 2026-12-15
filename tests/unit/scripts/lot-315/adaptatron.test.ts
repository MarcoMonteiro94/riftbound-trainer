import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, hashState, type CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const adaptatron = free("Adaptatron");
const seal = def("Seal of Focus");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(adaptatron, seal, sergeant);
const providers = DEFAULT_RULES.effectProviders;

const mightOf = (game: Game, id: CardInstanceId) => getMight(game.state, game.defs, id, providers);

function conquer(game: Game) {
  const [unit] = namedIn(game, "p1", "base", adaptatron.id);
  conquerWith(game, [unit!]);
  settle(game);
}

describe("Adaptatron: When I conquer, you may kill a gear. If you do, buff me.", () => {
  it("is registered with the conquer trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Adaptatron")).toBe(true);
    expect(CARD_SCRIPTS["Adaptatron"]!.abilities).toHaveLength(1);
  });

  it("chooses a gear to kill, asks may, kills only the chosen gear and buffs itself", () => {
    const game = makeGame(
      {
        p1: { base: [adaptatron.id, seal.id] },
        p2: { base: [seal.id] },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", adaptatron.id);
    const [ownGear] = namedIn(game, "p1", "base", seal.id);
    const [enemyGear] = namedIn(game, "p2", "base", seal.id);
    conquer(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([ownGear!, enemyGear!].sort());
    game.decide([enemyGear!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[enemyGear!]).toBeUndefined();
    expect(game.state.cards[ownGear!]).toBeDefined();
    expect(namedIn(game, "p2", "trash", seal.id)).toHaveLength(1);
    expect(mightOf(game, unit!)).toBe(4);
  });

  it("does nothing when the may is declined", () => {
    const game = makeGame({ p1: { base: [adaptatron.id] }, p2: { base: [seal.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", adaptatron.id);
    const [gear] = namedIn(game, "p2", "base", seal.id);
    conquer(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(false);
    resolveAll(game);
    expect(game.state.cards[gear!]).toBeDefined();
    expect(mightOf(game, unit!)).toBe(3);
  });

  it("does nothing and does not fail when there is no gear", () => {
    const game = makeGame({ p1: { base: [adaptatron.id] }, p2: { base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", adaptatron.id);
    conquer(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(mightOf(game, unit!)).toBe(3);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        { p1: { base: [adaptatron.id, seal.id] }, p2: { base: [seal.id] } },
        defs,
      );
      const [enemyGear] = namedIn(game, "p2", "base", seal.id);
      conquer(game);
      game.decide([enemyGear!]);
      settle(game);
      game.decide(true);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
