import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  conquerWith,
  defsOf,
  dummy,
  free,
  goldTokens,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  runCombat,
} from "./helpers";

const yeti = free("Yeti Brawler");
const weak = dummy("weak", 1);
const sturdy = dummy("sturdy", 4);
const defs = defsOf(yeti, weak, sturdy);

describe("Yeti Brawler: When I conquer, if you assigned 3 or more excess damage, play two Gold gears exhausted.", () => {
  it("is registered with the excess-damage conquer trigger", () => {
    expect(CARD_SCRIPTS["Yeti Brawler"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      effect: { kind: "playToken", token: "Gold", count: 2, location: "base", exhausted: true },
    });
  });

  it("plays two Gold tokens exhausted when conquering with 3 or more excess damage", () => {
    const game = makeGame({ p1: { base: [yeti.id] }, p2: { base: [weak.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", yeti.id);
    const [enemy] = namedIn(game, "p2", "base", weak.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0);
    const gold = goldTokens(game, "p1");
    expect(gold).toHaveLength(2);
    for (const token of gold) expect(game.state.cards[token]!.exhausted).toBe(true);
  });

  it("plays no Gold when excess damage is below 3", () => {
    const game = makeGame({ p1: { base: [yeti.id] }, p2: { base: [sturdy.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", yeti.id);
    const [enemy] = namedIn(game, "p2", "base", sturdy.id);
    placeAt(game, 0, "p2", [enemy!]);
    runCombat(game, [id!], 0);
    expect(goldTokens(game, "p1")).toHaveLength(0);
  });

  it("plays no Gold when conquering without an attack", () => {
    const game = makeGame({ p1: { base: [yeti.id] } }, defs);
    const [id] = namedIn(game, "p1", "base", yeti.id);
    conquerWith(game, [id!]);
    resolveAll(game);
    expect(goldTokens(game, "p1")).toHaveLength(0);
  });
});
