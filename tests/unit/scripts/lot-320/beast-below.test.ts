import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "../lot-317/helpers";

const card = free("Beast Below");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);

function optionsOf(game: Game): readonly string[] {
  const decision = game.state.pendingDecision!;
  expect(decision).toMatchObject({ kind: "chooseObjects" });
  return decision.options as readonly string[];
}

describe("Beast Below: When you play me, return another friendly unit and an enemy unit to their owners' hands.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Beast Below")).toBe(true);
    expect(CARD_SCRIPTS["Beast Below"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("returns one other friendly unit and one enemy unit to their owners' hands", () => {
    const game = makeGame(
      { p1: { hand: [card.id], base: [unit.id] }, p2: { base: [unit.id] } },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", unit.id);
    const [enemy] = namedIn(game, "p2", "base", unit.id);
    game.play(card.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", card.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", unit.id)).toContainEqual(expect.any(String));
    expect(game.state.players.p1.base).not.toContain(ally);
    expect(game.state.players.p2.base).not.toContain(enemy);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(1);
  });

  it("offers every other friendly unit and every enemy unit, never itself", () => {
    const game = makeGame(
      { p1: { hand: [card.id], base: [unit.id, unit.id] }, p2: { base: [unit.id, unit.id] } },
      defs,
    );
    const allies = namedIn(game, "p1", "base", unit.id);
    const enemies = namedIn(game, "p2", "base", unit.id);
    game.play(card.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...allies].sort());
    game.decide([allies[0]!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...enemies].sort());
    game.decide([enemies[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "hand", unit.id)).toHaveLength(1);
    expect(game.state.players.p2.base).toContain(enemies[1]);
  });

  it("returns nothing when there is no legal friendly or enemy target", () => {
    const noEnemy = makeGame({ p1: { hand: [card.id], base: [unit.id] } }, defs);
    const [ally] = namedIn(noEnemy, "p1", "base", unit.id);
    noEnemy.play(card.id);
    resolveAll(noEnemy);
    expect(noEnemy.state.players.p1.base).toContain(ally);
    expect(namedIn(noEnemy, "p1", "base", card.id)).toHaveLength(1);

    const noAlly = makeGame({ p1: { hand: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [enemy] = namedIn(noAlly, "p2", "base", unit.id);
    noAlly.play(card.id);
    resolveAll(noAlly);
    expect(noAlly.state.players.p2.base).toContain(enemy);
  });
});
