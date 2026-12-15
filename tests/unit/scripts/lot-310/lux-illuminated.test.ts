import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { DEFAULT_RULES, getMight, hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { baseOf, def, defsOf, exhaust, free, makeGame, resolveAll, type Game } from "./helpers";

const lux = free("Lux - Illuminated");
const spark = def("Final Spark");
const cleave = def("Cleave");
const rune = def("Fury Rune");
const tank: CardDefinition = {
  id: "tank",
  name: "tank",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 20,
  tags: [],
};
const defs = defsOf(lux, spark, cleave, tank, rune);
const providers = DEFAULT_RULES.effectProviders;

function tankOf(game: Game): string {
  return Object.values(game.state.cards).find((card) => card.defId === tank.id)!.id;
}

function runesOf(game: Game, seat: "p1" | "p2") {
  return Object.values(game.state.cards)
    .filter((card) => card.owner === seat && card.defId === rune.id && !card.exhausted)
    .map((card) => card.id);
}

function castExpensive(game: Game) {
  const target = tankOf(game);
  game.play(spark.id, { payWith: runesOf(game, "p1").map((id) => exhaust(id)) });
  if (game.state.pendingDecision) game.decide([target]);
  resolveAll(game);
}

describe("Lux - Illuminated: When you play a spell that costs 5 or more, give me +3 Might this turn.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Lux - Illuminated")).toBe(true);
  });

  it("gets +3 Might this turn when its controller plays a spell costing 5 or more", () => {
    const game = makeGame(
      {
        p1: { base: [lux.id], hand: [spark.id], runes: Array<string>(8).fill(rune.id) },
        p2: { base: [tank.id] },
      },
      defs,
    );
    const unit = baseOf(game, "p1")[0]!;
    expect(getMight(game.state, game.defs, unit, providers)).toBe(5);
    castExpensive(game);
    expect(getMight(game.state, game.defs, unit, providers)).toBe(8);
    game.apply({ type: "endTurn", seat: "p1" });
    expect(getMight(game.state, game.defs, unit, providers)).toBe(5);
  });

  it("two expensive spells stack +3 each", () => {
    const game = makeGame(
      {
        p1: {
          base: [lux.id],
          hand: [spark.id, spark.id],
          runes: Array<string>(16).fill(rune.id),
        },
        p2: { base: [tank.id] },
      },
      defs,
    );
    const unit = baseOf(game, "p1")[0]!;
    castExpensive(game);
    castExpensive(game);
    expect(getMight(game.state, game.defs, unit, providers)).toBe(11);
  });

  it("does not trigger on a spell costing 4 or less", () => {
    const game = makeGame(
      {
        p1: { base: [lux.id], hand: [cleave.id], runes: [rune.id] },
        p2: { base: [tank.id] },
      },
      defs,
    );
    const unit = baseOf(game, "p1")[0]!;
    const target = tankOf(game);
    game.play(cleave.id, {
      payWith: baseOf(game, "p1")
        .filter((id) => id !== unit)
        .map((id) => exhaust(id)),
    });
    if (game.state.pendingDecision) game.decide([target]);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit, providers)).toBe(5);
  });

  it("does not trigger on the opponent's expensive spell", () => {
    const game = makeGame(
      {
        p1: { base: [lux.id] },
        p2: { hand: [spark.id], runes: Array<string>(8).fill(rune.id), base: [tank.id] },
      },
      defs,
    );
    game.edit((draft) => {
      draft.turn.turnPlayer = "p2";
      draft.chain.priority = "p2";
    });
    const unit = baseOf(game, "p1")[0]!;
    const target = tankOf(game);
    game.play(spark.id, { payWith: runesOf(game, "p2").map((id) => exhaust(id)) });
    if (game.state.pendingDecision) game.decide([target]);
    resolveAll(game);
    expect(getMight(game.state, game.defs, unit, providers)).toBe(5);
  });

  it("replays to the same state", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { base: [lux.id], hand: [spark.id], runes: Array<string>(8).fill(rune.id) },
          p2: { base: [tank.id] },
        },
        defs,
      );
      castExpensive(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
