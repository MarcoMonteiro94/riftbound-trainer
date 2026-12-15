import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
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
} from "./helpers";

const temple = free("Shadow Temple");
const unit = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(temple, unit, gust);

function hold(controller: "p1" | "p2", holder: "p1" | "p2") {
  const game = makeGame(
    {
      p1: { base: [unit.id], mainDeck: Array<string>(6).fill(gust.id) },
      p2: { base: [unit.id], mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Shadow Temple", controller);
  const [mine] = namedIn(game, holder, "base", unit.id);
  placeAt(game, 0, controller, [mine!]);
  if (holder === "p1") {
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
  } else {
    game.apply({ type: "endTurn", seat: "p1" });
  }
  settle(game);
  resolveAll(game);
  return game;
}

const burned = (game: Game, seat: "p1" | "p2") => namedIn(game, seat, "trash", gust.id);

describe("Shadow Temple: When you hold here, [Burn 3].", () => {
  it("is registered with the hold trigger and Burn 3", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shadow Temple")).toBe(true);
    expect(CARD_SCRIPTS["Shadow Temple"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      effect: { kind: "burn", amount: 3 },
    });
  });

  it("burns the top 3 cards of the holder's Main Deck", () => {
    const game = hold("p1", "p1");
    expect(burned(game, "p1")).toHaveLength(3);
    expect(burned(game, "p2")).toHaveLength(0);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("does not burn when the opponent holds", () => {
    const game = hold("p2", "p2");
    expect(burned(game, "p1")).toHaveLength(0);
    expect(burned(game, "p2")).toHaveLength(3);
  });

  it("does not trigger without a hold here", () => {
    const game = makeGame(
      {
        p1: { mainDeck: Array<string>(6).fill(gust.id) },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Shadow Temple", null);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    resolveAll(game);
    expect(burned(game, "p1")).toHaveLength(0);
    expect(burned(game, "p2")).toHaveLength(0);
  });
});
