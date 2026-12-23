/** #1405: Rengar - Trophy Hunter can [Ambush] where there are only enemy units. */

import { describe, expect, it } from "vitest";
import { defsOf, free, makeGame, namedIn, opponentsTurn, placeAt, resolveAll } from "./helpers";

const rengar = free("Rengar - Trophy Hunter");
const poro = free("Daring Poro");

describe("Rengar - Trophy Hunter", () => {
  it("is played as a Reaction to a battlefield with enemy units only", () => {
    const game = makeGame(
      { p1: { hand: [rengar.id] }, p2: { base: [poro.id] } },
      defsOf(rengar, poro),
    );
    placeAt(game, 0, "p2", namedIn(game, "p2", "base", poro.id));
    opponentsTurn(game);
    const field = game.state.battlefields[0]!.card;
    game.play(rengar.id, { seat: "p1", location: { kind: "battlefield", id: field } });
    resolveAll(game);
    expect(game.state.battlefields[0]!.units.map((id) => game.state.cards[id]!.defId)).toContain(
      rengar.id,
    );
  });
});
