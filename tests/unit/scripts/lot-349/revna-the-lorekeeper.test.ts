import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  probeSpell,
  resolveAll,
  setExhausted,
  setPool,
} from "./helpers";

const revna = free("Revna the Lorekeeper");
const poro = free("Daring Poro");
const expensive = probeSpell(
  "expensive-revna",
  "Expensive Revna",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 4,
  },
);
const cheap = probeSpell(
  "cheap-revna",
  "Cheap Revna",
  { kind: "gainXp", amount: 0 },
  {
    energyCost: 0,
  },
);
const defs = defsOf(revna, poro, expensive.def, cheap.def);

function stage(hand: string[]) {
  const game = makeGame({ p1: { base: [revna.id], hand } }, defs, [expensive.script, cheap.script]);
  const [id] = namedIn(game, "p1", "base", revna.id);
  setExhausted(game, id!, true);
  return { game, id: id! };
}

describe("Revna the Lorekeeper: [Ganking]. When you play a spell, if you spent [4] or more, ready me.", () => {
  it("is registered with Ganking and the paid-cost spell trigger", () => {
    expect(CARD_SCRIPTS["Revna the Lorekeeper"]!.keywords).toEqual([{ id: "ganking" }]);
    expect(CARD_SCRIPTS["Revna the Lorekeeper"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "spell", paidCost: { op: "gte", value: 4 } },
      },
      effect: { kind: "ready", target: "self" },
    });
  });

  it("readies when you play a spell that costs 4 or more Energy", () => {
    const { game, id } = stage([expensive.def.id]);
    setPool(game, 4);
    game.play(expensive.def.id);
    resolveAll(game);
    expect(game.state.cards[id]!.exhausted).toBe(false);
  });

  it("does not ready for a cheap spell even after an earlier expensive spell this turn", () => {
    const { game, id } = stage([expensive.def.id, cheap.def.id]);
    setPool(game, 4);
    game.play(expensive.def.id);
    resolveAll(game);
    expect(game.state.cards[id]!.exhausted).toBe(false);
    setExhausted(game, id, true);
    game.play(cheap.def.id);
    resolveAll(game);
    expect(game.state.turnCounters.energySpentOnSpells.p1).toBe(4);
    expect(game.state.cards[id]!.exhausted).toBe(true);
  });

  it("does not ready for an expensive non-spell card", () => {
    const gear = {
      def: {
        id: "gear-revna",
        name: "Gear Revna",
        type: "gear" as const,
        domains: ["mind" as const],
        energyCost: 4,
        powerCost: [],
        tags: [],
      },
      script: {
        name: "Gear Revna",
        abilities: [] as [],
        effect: { kind: "gainXp" as const, amount: 0 },
      },
    };
    const game = makeGame(
      { p1: { base: [revna.id], hand: [gear.def.id] } },
      defsOf(revna, gear.def),
      [gear.script],
    );
    const [id] = namedIn(game, "p1", "base", revna.id);
    setExhausted(game, id!, true);
    setPool(game, 4);
    game.play(gear.def.id);
    resolveAll(game);
    expect(game.state.cards[id!]!.exhausted).toBe(true);
  });
});
