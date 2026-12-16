import { describe, expect, it } from "vitest";
import {
  becomeField,
  defsOf,
  free,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
  settle,
  type Game,
} from "../lot-317/helpers";
import { chaosRune } from "../lot-317/helpers";

const vista = free("Cosmic Vista");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(vista, sergeant, gust, chaosRune);

function hold(runes: number): Game {
  const game = makeGame(
    {
      p1: {
        base: [sergeant.id],
        runeDeck: Array<string>(runes).fill(chaosRune.id),
        mainDeck: Array<string>(8).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(8).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Cosmic Vista", "p1");
  const [unit] = namedIn(game, "p1", "base", sergeant.id);
  placeAt(game, 0, "p1", [unit!]);
  game.apply({ type: "endTurn", seat: "p1" });
  settle(game);
  game.apply({ type: "endTurn", seat: "p2" });
  settle(game);
  resolveAll(game);
  return game;
}

describe("Cosmic Vista: When you hold here, if your Rune Deck is empty, you score 1 point.", () => {
  it("scores the hold point and 1 more when the Rune Deck is empty", () => {
    const base = hold(5);
    const empty = hold(0);
    expect(empty.state.players.p1.points).toBe(base.state.players.p1.points + 1);
  });
});
