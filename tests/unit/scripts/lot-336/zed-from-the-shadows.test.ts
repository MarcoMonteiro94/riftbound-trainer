import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, setPool, type Game } from "./helpers";

const zed = free("Zed - From the Shadows");
const poro = free("Daring Poro");
const defs = defsOf(zed, poro);
const SHADOW_CLONE = "token:Shadow Clone";

function playZed(paid: boolean | null): Game {
  const game = makeGame({ p1: { hand: paid === null ? [zed.id] : [zed.id, poro.id] } }, defs);
  setPool(game, 4, { fury: 1 });
  game.play(zed.id);
  if (paid !== null) {
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(paid);
  } else {
    expect(game.state.pendingDecision).toBeNull();
  }
  resolveAll(game);
  return game;
}

describe("Zed - From the Shadows: discard 1 as an additional cost; if paid, play a 0 Might Shadow Clone token.", () => {
  it("is registered with the optional discard and the token trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Zed - From the Shadows")).toBe(true);
    expect(CARD_SCRIPTS["Zed - From the Shadows"]!.additionalCosts).toMatchObject([
      { id: "discard", optional: true, cost: { discard: { count: 1 } } },
    ]);
    expect(CARD_SCRIPTS["Zed - From the Shadows"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
    });
  });

  it("pays the discard to play a 0 Might Shadow Clone unit token to the base", () => {
    const game = playZed(true);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    const clones = namedIn(game, "p1", "base", SHADOW_CLONE);
    expect(clones).toHaveLength(1);
    expect(game.state.cards[clones[0]!]).toMatchObject({ token: true, exhausted: true });
    expect(game.state.cards[clones[0]!]!.damage).toBe(0);
    expect(game.state.cards[clones[0]!]!.stunned).not.toBe(true);
  });

  it("declining keeps the card and plays no token", () => {
    const game = playZed(false);
    expect(namedIn(game, "p1", "hand", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", SHADOW_CLONE)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", zed.id)).toHaveLength(1);
  });

  it("does not offer the discard when there is no other card in hand", () => {
    const game = playZed(null);
    expect(namedIn(game, "p1", "base", SHADOW_CLONE)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", zed.id)).toHaveLength(1);
  });
});
