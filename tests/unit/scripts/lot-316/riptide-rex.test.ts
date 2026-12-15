import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  cast,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  placeAt,
  resolveAll,
  def,
} from "./helpers";

const rex = free("Riptide Rex");
const sergeant = free("Vanguard Sergeant");
const watcher = free("Thousand-Tailed Watcher");
const defs = defsOf(rex, sergeant, watcher, def("Mind Rune"));

describe("Riptide Rex: When you play me, deal 6 to an enemy unit at a battlefield.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Riptide Rex")).toBe(true);
  });

  it("asks among enemy units at battlefields and deals 6 to the chosen one", () => {
    const game = makeGame(
      {
        p1: { hand: [rex.id], base: [sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id, watcher.id] },
      },
      defs,
    );
    const [enemyA, enemyB] = namedIn(game, "p2", "base", sergeant.id);
    const [inBase] = namedIn(game, "p2", "base", watcher.id);
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    placeAt(game, 0, "p2", [enemyA!, enemyB!]);
    game.play(rex.id);
    expect([...optionsOf(game)].sort()).toEqual([enemyA, enemyB].sort());
    expect(optionsOf(game)).not.toContain(inBase);
    expect(optionsOf(game)).not.toContain(ally);
    game.decide([enemyA!]);
    resolveAll(game);
    expect(game.state.cards[enemyA!]).toBeUndefined();
    expect(game.state.cards[enemyB!]).toBeDefined();
    expect(namedIn(game, "p1", "base", rex.id)).toHaveLength(1);
  });

  it("still enters when there is no enemy unit at a battlefield", () => {
    const game = makeGame({ p1: { hand: [rex.id] }, p2: { base: [sergeant.id] } }, defs);
    cast(game, rex.id);
    expect(namedIn(game, "p1", "base", rex.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toHaveLength(1);
  });

  it("deals exactly 6 to a 7 Might enemy unit", () => {
    const game = makeGame({ p1: { hand: [rex.id] }, p2: { base: [watcher.id] } }, defs);
    const [enemy] = namedIn(game, "p2", "base", watcher.id);
    placeAt(game, 0, "p2", [enemy!]);
    cast(game, rex.id, [[enemy!]]);
    expect(game.state.cards[enemy!]!.damage).toBe(6);
  });
});
