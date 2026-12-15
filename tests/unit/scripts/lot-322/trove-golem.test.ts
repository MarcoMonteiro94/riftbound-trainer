import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const golem = free("Trove Golem");
const defs = defsOf(golem);

describe("Trove Golem: When you play me, play four Gold gear tokens exhausted.", () => {
  it("is registered with the play trigger and four exhausted Gold tokens", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Trove Golem")).toBe(true);
    expect(CARD_SCRIPTS["Trove Golem"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 4, location: "base", exhausted: true },
    });
  });

  it("plays four Gold gear tokens exhausted in your base", () => {
    const game = makeGame({ p1: { hand: [golem.id] } }, defs);
    game.play(golem.id);
    resolveAll(game);
    const gold = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toHaveLength(4);
    for (const token of gold) {
      expect(game.state.cards[token]).toMatchObject({ token: true, exhausted: true });
      expect(game.defs[game.state.cards[token]!.defId]).toMatchObject({
        name: "Gold",
        type: "gear",
      });
    }
    expect(namedIn(game, "p2", "base", "token:Gold")).toHaveLength(0);
  });
});
