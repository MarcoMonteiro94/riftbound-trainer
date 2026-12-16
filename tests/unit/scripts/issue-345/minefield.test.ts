import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  resolveAll,
  type Game,
} from "./helpers";

const minefield = free("Minefield");
const unit = free("Vanguard Sergeant");
const poro = free("Daring Poro");
const gust = free("Gust");
const incinerate = free("Incinerate");
const defs = defsOf(minefield, unit, poro, gust, incinerate);

function conquer(deck: readonly string[], index: 0 | 1 = 0): Game {
  const game = makeGame(
    {
      p1: { base: [unit.id], mainDeck: deck },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Minefield", null);
  if (index === 1) becomeField(game, 1, "Vanguard Sergeant", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  conquerWith(game, [mine!], index);
  resolveAll(game);
  return game;
}

describe("Minefield: When you conquer here, put the top 2 cards of your Main Deck into your trash.", () => {
  it("is registered with the conquer-here trigger and burn 2", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Minefield")).toBe(true);
    expect(CARD_SCRIPTS["Minefield"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: { kind: "burn", amount: 2 },
    });
  });

  it("puts the top two cards of the holder's deck into their trash", () => {
    const game = conquer([poro.id, gust.id, incinerate.id, poro.id, gust.id]);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", incinerate.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(3);
  });

  it("does not trigger when a different battlefield is conquered", () => {
    const game = conquer([poro.id, gust.id, incinerate.id, poro.id, gust.id], 1);
    expect(namedIn(game, "p1", "trash", poro.id)).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });
});
