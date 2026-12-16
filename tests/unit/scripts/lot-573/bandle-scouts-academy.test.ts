import { describe, expect, it } from "vitest";
import { becomeField, defsOf, free, makeGame, namedIn, resolveAll, settle } from "./helpers";

const academy = free("Bandle Scouts' Academy");
const hidden = free("Bushwhack");
const defs = defsOf(academy, hidden);

describe("Bandle Scouts' Academy: When you hide a card here, play a Gold gear token exhausted.", () => {
  it("plays an exhausted Gold token when a card is hidden here", () => {
    const game = makeGame({ p1: { hand: [hidden.id] } }, defs);
    becomeField(game, 0, "Bandle Scouts' Academy", "p1");
    const card = game.state.players.p1.hand[0]!;
    game.edit((draft) => {
      draft.runePools.p1.universal = 1;
    });
    game.apply({
      type: "hide",
      seat: "p1",
      cardId: card,
      battlefieldId: game.state.battlefields[0]!.card,
    });
    settle(game);
    resolveAll(game);
    const [gold] = namedIn(game, "p1", "base", "token:Gold");
    expect(gold).toBeDefined();
    expect(game.state.cards[gold!]).toMatchObject({ token: true, exhausted: true });
  });
});
