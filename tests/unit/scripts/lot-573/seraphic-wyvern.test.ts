import { describe, expect, it } from "vitest";
import { defsOf, driveAuto, free, makeGame, namedIn, rune, settle } from "./helpers";

const wyvern = free("Seraphic Wyvern");
const defs = defsOf(wyvern, rune);

function channelsAfterTurn(withWyvern: boolean) {
  const game = makeGame(
    {
      p1: { base: withWyvern ? [wyvern.id] : [], runeDeck: Array<string>(8).fill(rune.id) },
      p2: { runeDeck: Array<string>(8).fill(rune.id), mainDeck: Array<string>(8).fill(wyvern.id) },
    },
    defs,
  );
  const before = namedIn(game, "p1", "base", rune.id).length;
  game.apply({ type: "endTurn", seat: "p1" });
  driveAuto(game);
  game.apply({ type: "endTurn", seat: "p2" });
  driveAuto(game);
  settle(game);
  const runes = namedIn(game, "p1", "base", rune.id);
  return {
    added: runes.length - before,
    exhausted: runes.filter((id) => game.state.cards[id]!.exhausted).length,
  };
}

describe("Seraphic Wyvern: when you channel runes, channel 1 additional rune exhausted.", () => {
  it("channels one more rune than usual, entering exhausted", () => {
    const base = channelsAfterTurn(false);
    const boosted = channelsAfterTurn(true);
    expect(boosted.added).toBe(base.added + 1);
    expect(boosted.exhausted).toBe(base.exhausted + 1);
  });
});
