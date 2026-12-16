import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight } from "@/lib/sim/engine";
import {
  baseOf,
  cast,
  defsOf,
  free,
  handOf,
  makeGame,
  trashOf,
  toBattlefield,
} from "../lot-319/helpers";

const providers = DEFAULT_RULES.effectProviders;
const sergeant = free("Vanguard Sergeant");
const poro = free("Daring Poro");

describe("Supernova: Deal 10 to a unit. Draw 2.", () => {
  const supernova = free("Supernova");
  const defs = defsOf(supernova, sergeant, poro);

  it("kills the chosen unit and draws two cards", () => {
    const game = makeGame(
      {
        p1: { hand: [supernova.id], mainDeck: [poro.id, poro.id, poro.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
    );
    const target = baseOf(game, "p2")[0]!;
    cast(game, supernova.id, [[target]]);
    // Lethal damage kills at the Cleanup (323.4) that follows the spell.
    expect(trashOf(game, "p2").map((id) => game.state.cards[id]!.defId)).toEqual([sergeant.id]);
    expect(handOf(game, "p1")).toHaveLength(2);
  });
});

describe("Avalanche: Deal 3 to all units in bases.", () => {
  const avalanche = free("Avalanche");
  const defs = defsOf(avalanche, sergeant, poro);

  it("hits every unit in a base, friendly or enemy", () => {
    const game = makeGame(
      { p1: { hand: [avalanche.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const mine = baseOf(game, "p1")[0]!;
    const theirs = baseOf(game, "p2")[0]!;
    cast(game, avalanche.id);
    expect(game.state.cards[mine]!.damage).toBe(3);
    expect(game.state.cards[theirs]!.damage).toBe(3);
  });

  it("spares units at a battlefield", () => {
    const game = makeGame({ p1: { hand: [avalanche.id] }, p2: { base: [sergeant.id] } }, defs);
    const unit = baseOf(game, "p2")[0]!;
    toBattlefield(game, unit, 0);
    cast(game, avalanche.id);
    expect(game.state.cards[unit]!.damage).toBe(0);
  });
});

describe("Riptide Mage: When you play me, give an enemy unit -3 Might this turn.", () => {
  const mage = free("Riptide Mage");
  const defs = defsOf(mage, sergeant);

  it("shrinks the chosen enemy unit by 3 this turn", () => {
    const game = makeGame({ p1: { hand: [mage.id] }, p2: { base: [sergeant.id] } }, defs);
    const enemy = baseOf(game, "p2")[0]!;
    const before = getMight(game.state, game.defs, enemy, providers);
    cast(game, mage.id, [[enemy]]);
    expect(getMight(game.state, game.defs, enemy, providers)).toBe(before - 3);
  });
});

describe("High Note: Give a unit -Might equal to your exhausted units.", () => {
  const note = free("High Note");
  const defs = defsOf(note, sergeant, poro);

  it("subtracts one Might per exhausted friendly unit", () => {
    const game = makeGame(
      { p1: { hand: [note.id], base: [poro.id, poro.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const enemy = baseOf(game, "p2")[0]!;
    game.edit((draft) => {
      for (const id of baseOf(game, "p1")) draft.cards[id]!.exhausted = true;
    });
    const before = getMight(game.state, game.defs, enemy, providers);
    cast(game, note.id, [[enemy]]);
    expect(getMight(game.state, game.defs, enemy, providers)).toBe(before - 2);
  });
});
