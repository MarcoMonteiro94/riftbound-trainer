import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, hasKeyword } from "@/lib/sim/engine";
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

const sivir = free("Sivir - Mercenary");
const poro = free("Daring Poro");
const onePower = probeSpell(
  "one-power",
  "One Power",
  { kind: "gainXp", amount: 0 },
  {
    powerCost: ["fury"],
  },
);
const twoPower = probeSpell(
  "two-power",
  "Two Power",
  { kind: "gainXp", amount: 0 },
  {
    powerCost: ["fury", "fury"],
  },
);
const defs = defsOf(sivir, poro, onePower.def, twoPower.def);
const providers = DEFAULT_RULES.effectProviders;
const hasGanking = (game: Game, id: string) =>
  hasKeyword(game.state, game.defs, id as never, "ganking", providers);

describe("Sivir - Mercenary: [Accelerate]. If you've spent at least [rainbow][rainbow] this turn, I have +2 Might and [Ganking].", () => {
  it("is registered with Accelerate and the two-Power threshold", () => {
    expect(CARD_SCRIPTS["Sivir - Mercenary"]!.keywords).toEqual([{ id: "accelerate" }]);
    expect(CARD_SCRIPTS["Sivir - Mercenary"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: {
        kind: "spentAtLeast",
        whose: "you",
        resource: "power",
        compare: { op: "gte", value: 2 },
      },
    });
  });

  it("has no bonus before spending two Power, and only a single Power is not enough", () => {
    const game = makeGame({ p1: { base: [sivir.id], hand: [onePower.def.id] } }, defs, [
      onePower.script,
    ]);
    const [id] = namedIn(game, "p1", "base", sivir.id);
    expect(mightOf(game, id!)).toBe(4);
    expect(hasGanking(game, id!)).toBe(false);
    setPool(game, 0, { fury: 1 });
    game.play(onePower.def.id);
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(4);
    expect(hasGanking(game, id!)).toBe(false);
  });

  it("gains +2 Might and [Ganking] after spending two Power across spells", () => {
    const game = makeGame(
      { p1: { base: [sivir.id], hand: [onePower.def.id, onePower.def.id] } },
      defs,
      [onePower.script],
    );
    const [id] = namedIn(game, "p1", "base", sivir.id);
    setPool(game, 0, { fury: 2 });
    game.play(onePower.def.id);
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(4);
    game.play(onePower.def.id);
    resolveAll(game);
    expect(game.state.turnCounters.powerSpent.p1).toBe(2);
    expect(mightOf(game, id!)).toBe(6);
    expect(hasGanking(game, id!)).toBe(true);
  });

  it("also counts two Power paid in one spell", () => {
    const game = makeGame({ p1: { base: [sivir.id], hand: [twoPower.def.id] } }, defs, [
      twoPower.script,
    ]);
    const [id] = namedIn(game, "p1", "base", sivir.id);
    setPool(game, 0, { fury: 2 });
    game.play(twoPower.def.id);
    resolveAll(game);
    expect(mightOf(game, id!)).toBe(6);
    expect(hasGanking(game, id!)).toBe(true);
  });
});
