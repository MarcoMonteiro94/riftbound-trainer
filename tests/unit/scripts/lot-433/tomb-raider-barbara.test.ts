import { describe, expect, it } from "vitest";
import { hashState } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const barbara = free("Tomb-Raider Barbara");
const gear = free("Brutalizer");
const rune = def("Fury Rune");
const gust = free("Gust");
const defs = defsOf(barbara, gear, rune, gust);

function runes(count: number): string[] {
  return Array<string>(count).fill(rune.id);
}

describe("Tomb-Raider Barbara: When you play me, if you control 7 or more runes, choose an enemy gear. If it's Empowered, disempower it; otherwise kill it.", () => {
  it("is registered with the 7-rune trigger and the conditional disempower/kill", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Tomb-Raider Barbara")).toBe(true);
    expect(CARD_SCRIPTS["Tomb-Raider Barbara"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "gte", value: 7 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", controller: "enemy" },
            count: { exact: 1 },
            bind: "gear",
          },
          {
            kind: "if",
            condition: { kind: "boundEmpowered", bound: "gear" },
            then: { kind: "disempower", target: { bound: "gear" } },
            else: { kind: "kill", target: { bound: "gear" } },
          },
        ],
      },
    });
  });

  it("kills an enemy gear that is not Empowered", () => {
    const game = makeGame(
      {
        p1: { hand: [barbara.id], runes: runes(7), mainDeck: Arr(gust.id) },
        p2: { base: [gear.id], mainDeck: Arr(gust.id) },
      },
      defs,
    );
    game.play(barbara.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", barbara.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(0);
  });

  it("only disempowers an enemy gear that is Empowered", () => {
    const game = makeGame(
      {
        p1: { hand: [barbara.id], runes: runes(7), mainDeck: Arr(gust.id) },
        p2: { base: [gear.id], mainDeck: Arr(gust.id) },
      },
      defs,
    );
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    game.edit((draft) => {
      draft.cards[enemyGear!]!.empowered = true;
    });
    game.play(barbara.id);
    resolveAll(game);
    expect(namedIn(game, "p2", "base", gear.id)).toEqual([enemyGear]);
    expect(game.state.cards[enemyGear!]!.empowered).toBeUndefined();
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(0);
  });

  it("does not trigger with fewer than 7 runes", () => {
    const game = makeGame(
      {
        p1: { hand: [barbara.id], runes: runes(6), mainDeck: Arr(gust.id) },
        p2: { base: [gear.id], mainDeck: Arr(gust.id) },
      },
      defs,
    );
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    game.edit((draft) => {
      draft.cards[enemyGear!]!.empowered = true;
    });
    game.play(barbara.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(game.state.cards[enemyGear!]!.empowered).toBe(true);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
  });

  it("does not trigger when the opponent has no gear to choose", () => {
    const game = makeGame(
      {
        p1: { hand: [barbara.id], runes: runes(7), mainDeck: Arr(gust.id) },
        p2: { mainDeck: Arr(gust.id) },
      },
      defs,
    );
    game.play(barbara.id);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p1", "base", barbara.id)).toHaveLength(1);
    expect(game.state.chain.items).toHaveLength(0);
  });

  it("replays deterministically", () => {
    const run = () => {
      const game = makeGame(
        {
          p1: { hand: [barbara.id], runes: runes(7), mainDeck: Arr(gust.id) },
          p2: { base: [gear.id], mainDeck: Arr(gust.id) },
        },
        defs,
      );
      game.play(barbara.id);
      resolveAll(game);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});

function Arr(id: string): string[] {
  return Array<string>(6).fill(id);
}
