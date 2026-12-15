import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  chaosRune,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  settle,
  type Game,
} from "../lot-317/helpers";

const card = free("Master Bingwen");
const axe = free("Spinning Axe");
const defs = defsOf(card, axe, chaosRune);

function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

describe("Master Bingwen: [Weaponmaster].", () => {
  it("is registered with Weaponmaster", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Master Bingwen")).toBe(true);
    expect(CARD_SCRIPTS["Master Bingwen"]!.keywords).toEqual([{ id: "weaponmaster" }]);
  });

  it("on play, may Equip a friendly Equipment to itself for [A] less, even already attached", () => {
    const game = makeGame({ p1: { hand: [card.id], base: [axe.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    game.play(card.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toEqual([gear!]);
    game.decide([gear!]);
    resolveAll(game);
    const [master] = namedIn(game, "p1", "base", card.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(master);
    expect(game.state.cards[master!]!.attachments).toEqual([gear]);
  });

  it("declining to choose an Equipment leaves it in Base", () => {
    const game = makeGame({ p1: { hand: [card.id], base: [axe.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", axe.id);
    game.play(card.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBeUndefined();
    expect(namedIn(game, "p1", "base", axe.id)).toHaveLength(1);
  });

  it("offers nothing when there is no friendly Equipment", () => {
    const game = makeGame({ p1: { hand: [card.id] } }, defs);
    game.play(card.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", card.id)).toHaveLength(1);
  });
});
