import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, getMight, isUnitGear, legalIntents, matchesFilter } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const porobot = free("Patched Porobot");
const gear = free("Hunter's Machete");
const gust = free("Gust");
const defs = defsOf(porobot, gear, gust);

function playWithGear(gears: number) {
  const game = makeGame(
    {
      p1: {
        hand: [porobot.id],
        base: Array.from({ length: gears }, () => gear.id),
        mainDeck: [gust.id, gust.id, gust.id],
      },
    },
    defs,
  );
  game.play(porobot.id);
  resolveAll(game);
  const [unit] = namedIn(game, "p1", "base", porobot.id);
  return { game, unit: unit! };
}

describe("Patched Porobot: (I enter exhausted.) When you play me, if you control 3 or more other gear, draw 1.", () => {
  it("is registered with the card-played condition over friendly gear", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Patched Porobot")).toBe(true);
    expect(CARD_SCRIPTS["Patched Porobot"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "gear", controller: "friendly", not: { self: true } },
          compare: { op: "gte", value: 3 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("enters exhausted and draws 1 with 3 or more other gear", () => {
    const { game, unit } = playWithGear(3);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
  });

  it("is a printed Unit-Gear: a Gear that is also a Unit, with Might and Standard Move", () => {
    const { game, unit } = playWithGear(0);
    const definition = game.defs[porobot.id]! as (typeof game.defs)[string] & {
      readonly unitGear?: boolean;
    };
    expect(definition.type).toBe("gear");
    expect(definition.unitGear).toBe(true);
    expect(isUnitGear(game.state, unit)).toBe(true);
    const ctx = {
      defs: game.defs,
      rules: DEFAULT_RULES,
      source: unit,
      controller: "p1" as const,
      bindings: {},
    };
    expect(matchesFilter(game.state, unit, { type: "unit" }, ctx)).toBe(true);
    expect(matchesFilter(game.state, unit, { type: "gear" }, ctx)).toBe(true);
    expect(getMight(game.state, game.defs, unit, DEFAULT_RULES.effectProviders)).toBe(2);
    expect(game.state.turnCounters.cardPlayed.p1.unit).toBe(1);
    expect(game.state.turnCounters.cardPlayed.p1.gear).toBe(1);
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = false;
    });
    const moves = legalIntents(game.state, "p1", game.defs).filter(
      (intent) => intent.type === "standardMove" && intent.unitIds.includes(unit),
    );
    expect(moves.length).toBeGreaterThan(0);
  });

  it("does not draw with 2 other gear", () => {
    const { game, unit } = playWithGear(2);
    expect(game.state.cards[unit]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });
});
