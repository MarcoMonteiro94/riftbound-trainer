/** #1405: Death from Below, "if it had 3 Might or less, do this: you may play this from your trash". */

import { describe, expect, it } from "vitest";
import { def, defsOf, free, makeGame, only, placeAt } from "./helpers";

const death = free("Death from Below");
const poro = free("Daring Poro");
const other = { ...poro, id: "other", name: "Other" };
const gust = def("Gust");
const deck = Array<string>(8).fill(gust.id);

function cast() {
  const game = makeGame(
    { p1: { hand: [death.id], mainDeck: deck }, p2: { base: [poro.id, "other"], mainDeck: deck } },
    defsOf(death, poro, other, gust),
  );
  const first = only(game, "p2", "base", poro.id);
  const second = only(game, "p2", "base", "other");
  placeAt(game, 0, "p2", [first, second]);
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  game.play(death.id);
  if (game.state.pendingDecision !== null) game.decide([first]);
  game.passBoth();
  return { game, second };
}

describe("Death from Below", () => {
  it("asks the replay at once, as a Reflexive Trigger the opponent can respond to", () => {
    const { game, second } = cast();
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo", seat: "p1" });
    game.decide(true);
    expect(game.state.chain.items).toHaveLength(1);
    for (let guard = 0; guard < 10 && game.state.chain.items.length > 0; guard += 1) {
      const decision = game.state.pendingDecision;
      // The replay kills `second` (2 Might) and offers the card once more.
      if (decision !== null) game.decide(decision.kind === "yesNo" ? false : [second]);
      else game.passBoth();
    }
    expect(game.state.cards[second]).toBeUndefined();
    expect(game.state.runePools.p1.universal).toBe(0);
  });

  it("can be declined, and gives no permission for later", () => {
    const { game } = cast();
    game.decide(false);
    expect(game.state.chain.items).toHaveLength(0);
    const card = only(game, "p1", "trash", death.id);
    expect(game.state.cards[card]!.grantedPlayFrom).toBeUndefined();
  });
});
