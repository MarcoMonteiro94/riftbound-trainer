import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const bot = free("Dropboarder");
const gear = free("Brutalizer");
const defs = defsOf(bot, gear);

describe("Dropboarder: When you play me, if you control two or more gear, ready me.", () => {
  it("is registered with the two-gear condition on the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Dropboarder")).toBe(true);
    expect(CARD_SCRIPTS["Dropboarder"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "gear", controller: "friendly" },
          compare: { op: "gte", value: 2 },
        },
      },
      effect: { kind: "ready", target: "self" },
    });
  });

  it("enters ready with two friendly gear on the board", () => {
    const game = makeGame({ p1: { hand: [bot.id], base: [gear.id, gear.id] } }, defs);
    game.play(bot.id);
    resolveAll(game);
    const [played] = namedIn(game, "p1", "base", bot.id);
    expect(game.state.cards[played!]!.exhausted).toBe(false);
  });

  it("enters exhausted with one gear or only one friendly gear and one enemy gear", () => {
    const one = makeGame({ p1: { hand: [bot.id], base: [gear.id] } }, defs);
    one.play(bot.id);
    resolveAll(one);
    expect(one.state.cards[namedIn(one, "p1", "base", bot.id)[0]!]!.exhausted).toBe(true);

    const split = makeGame(
      { p1: { hand: [bot.id], base: [gear.id] }, p2: { base: [gear.id] } },
      defs,
    );
    split.play(bot.id);
    resolveAll(split);
    expect(split.state.cards[namedIn(split, "p1", "base", bot.id)[0]!]!.exhausted).toBe(true);
  });
});
