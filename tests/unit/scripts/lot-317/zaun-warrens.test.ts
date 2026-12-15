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
  settle,
} from "./helpers";

const warrens = free("Zaun Warrens");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(warrens, sergeant, gust);

describe("Zaun Warrens: When you conquer here, discard 1, then draw 1.", () => {
  it("is registered with the conquer trigger and discard/draw", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Zaun Warrens")).toBe(true);
    expect(CARD_SCRIPTS["Zaun Warrens"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "discard", amount: 1 },
          { kind: "draw", amount: 1 },
        ],
      },
    });
  });

  it("discards a chosen card and draws 1", () => {
    const game = makeGame(
      {
        p1: {
          base: [sergeant.id],
          hand: [gust.id, gust.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Zaun Warrens");
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const hand = namedIn(game, "p1", "hand", gust.id);
    conquerWith(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    game.decide([hand[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", gust.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(game.state.players.p1.mainDeck).toHaveLength(5);
  });

  it("with an empty hand still draws 1", () => {
    const game = makeGame(
      {
        p1: {
          base: [sergeant.id],
          mainDeck: Array<string>(6).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Zaun Warrens");
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    conquerWith(game, [attacker!]);
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});
