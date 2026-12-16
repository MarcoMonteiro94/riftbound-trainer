import { describe, expect, it } from "vitest";
import {
  defsOf,
  free,
  makeGame,
  rejectionOf,
  becomeField,
  setPool,
  resolveAll,
} from "../lot-336/helpers";

const gust = free("Gust");
const defs = defsOf(free("Black Market"), gust);

describe("Black Market: [A][A]: Draw 1. Each player may use this ability once on their turn.", () => {
  it("lets you draw for [A][A] once, even without controlling it", () => {
    const game = makeGame({ p1: { mainDeck: Array<string>(5).fill(gust.id) } }, defs);
    becomeField(game, 0, "Black Market", "p2");
    setPool(game, 0, { fury: 4 });
    const card = game.state.battlefields[0]!.card;
    const hand = game.state.players.p1.hand.length;
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: card,
      abilityId: "drawOncePerPlayer",
    } as never);
    resolveAll(game);
    expect(game.state.players.p1.hand.length).toBe(hand + 1);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: card,
          abilityId: "drawOncePerPlayer",
        } as never),
      ).code,
    ).toBeTruthy();
  });
});
