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

const singularity = free("Singularity");
const sergeant = free("Vanguard Sergeant");
const watcher = free("Thousand-Tailed Watcher");
const defs = defsOf(singularity, sergeant, watcher, def("Mind Rune"));

describe("Singularity: Deal 6 to each of up to two units.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Singularity")).toBe(true);
  });

  it("deals 6 to each of the two chosen units, friendly or enemy", () => {
    const game = makeGame(
      {
        p1: { hand: [singularity.id], base: [sergeant.id] },
        p2: { base: [sergeant.id, sergeant.id, watcher.id] },
      },
      defs,
    );
    const [ally] = namedIn(game, "p1", "base", sergeant.id);
    const [enemyA, enemyB] = namedIn(game, "p2", "base", sergeant.id);
    const [watching] = namedIn(game, "p2", "base", watcher.id);
    placeAt(game, 0, "p2", [enemyA!]);
    game.play(singularity.id);
    expect(optionsOf(game)).toHaveLength(4);
    game.decide([ally!, enemyA!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", sergeant.id)).toEqual([enemyB]);
    expect(game.state.cards[watching!]!.damage).toBe(0);
  });

  it("can choose fewer than two, including none", () => {
    const one = makeGame({ p1: { hand: [singularity.id] }, p2: { base: [sergeant.id] } }, defs);
    const [enemy] = namedIn(one, "p2", "base", sergeant.id);
    one.play(singularity.id);
    one.decide([enemy!]);
    resolveAll(one);
    expect(namedIn(one, "p2", "trash", sergeant.id)).toHaveLength(1);

    const zero = makeGame({ p1: { hand: [singularity.id] }, p2: { base: [sergeant.id] } }, defs);
    const [survivor] = namedIn(zero, "p2", "base", sergeant.id);
    zero.play(singularity.id);
    zero.decide([]);
    resolveAll(zero);
    expect(zero.state.cards[survivor!]!.damage).toBe(0);
    expect(namedIn(zero, "p2", "base", sergeant.id)).toHaveLength(1);
  });

  it("can be played with no units on the board", () => {
    const game = makeGame({ p1: { hand: [singularity.id] } }, defs);
    cast(game, singularity.id);
    expect(namedIn(game, "p1", "trash", singularity.id)).toHaveLength(1);
  });
});
