import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  mightOf,
  namedIn,
  probeSpell,
  resolveAll,
  setPool,
  type Game,
} from "./helpers";

const neophyte = free("Prepared Neophyte");
const poro = free("Daring Poro");
const expensive = probeSpell(
  "expensive-spell",
  "Expensive Spell",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 4,
  },
);
const cheap = probeSpell(
  "cheap-spell",
  "Cheap Spell",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 3,
  },
);
const gear = {
  def: {
    id: "neophyte-gear",
    name: "Neophyte Gear",
    type: "gear" as const,
    domains: ["mind" as const],
    energyCost: 4,
    powerCost: [],
    tags: [],
  },
  script: {
    name: "Neophyte Gear",
    abilities: [] as [],
    effect: { kind: "gainXp" as const, amount: 0 },
  },
};
const defs = defsOf(neophyte, poro, expensive.def, cheap.def, gear.def);
const hasBonus = (game: Game, id: CardInstanceId) => mightOf(game, id) === 5;

describe("Prepared Neophyte: If you've spent [4] or more Energy to play a spell this turn, I have +4 Might.", () => {
  it("is registered with the spell Energy-spent condition", () => {
    expect(CARD_SCRIPTS["Prepared Neophyte"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "spentAtLeast",
        whose: "you",
        resource: "energy",
        on: "spell",
        compare: { op: "gte", value: 4 },
      },
    });
  });

  it("has +4 Might after spending 4 Energy to play a spell", () => {
    const game = makeGame({ p1: { base: [neophyte.id], hand: [expensive.def.id] } }, defs, [
      expensive.script,
    ]);
    const [id] = namedIn(game, "p1", "base", neophyte.id);
    expect(mightOf(game, id!)).toBe(1);
    setPool(game, 4);
    game.play(expensive.def.id);
    resolveAll(game);
    expect(hasBonus(game, id!)).toBe(true);
  });

  it("does not trigger after spending only 3 Energy on a spell", () => {
    const game = makeGame({ p1: { base: [neophyte.id], hand: [cheap.def.id] } }, defs, [
      cheap.script,
    ]);
    const [id] = namedIn(game, "p1", "base", neophyte.id);
    setPool(game, 3);
    game.play(cheap.def.id);
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(1);
  });

  it("does not count Energy spent on a non-spell card", () => {
    const game = makeGame({ p1: { base: [neophyte.id], hand: [gear.def.id] } }, defs, [
      gear.script,
    ]);
    const [id] = namedIn(game, "p1", "base", neophyte.id);
    setPool(game, 4);
    game.play(gear.def.id);
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(1);
  });
});
