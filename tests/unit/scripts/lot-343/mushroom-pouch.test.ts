import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, resolveAll, settle } from "./helpers";

const pouch = free("Mushroom Pouch");
const hidden = free("Teemo - Strategist");
const poro = free("Daring Poro");
const gust = free("Gust");
const defs = defsOf(pouch, hidden, poro, gust);

function staged(withHidden: boolean) {
  const game = makeGame(
    {
      p1: {
        hand: [pouch.id, hidden.id],
        base: [poro.id],
        mainDeck: Array<string>(6).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(6).fill(gust.id) },
    },
    defs,
  );
  const [guard] = namedIn(game, "p1", "base", poro.id);
  placeAt(game, 0, "p1", [guard!]);
  const field = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.runePools.p1.universal = 1;
  });
  game.play(pouch.id);
  resolveAll(game);
  if (withHidden) {
    const [card] = namedIn(game, "p1", "hand", hidden.id);
    game.apply({ type: "hide", seat: "p1", cardId: card!, battlefieldId: field });
  }
  return game;
}

describe("Mushroom Pouch: At the start of your Beginning Phase, if you control a facedown card at a battlefield, draw 1.", () => {
  it("is registered with the Beginning Phase trigger gated by a friendly facedown card", () => {
    expect(CARD_SCRIPTS["Mushroom Pouch"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "phaseStarted",
        phase: "beginning",
        player: "you",
        condition: {
          kind: "count",
          filter: { zone: "facedown", controller: "friendly" },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    });
  });

  it("draws 1 at your Beginning Phase while you control a facedown card at a battlefield", () => {
    const game = staged(true);
    expect(game.state.battlefields[0]!.facedown).not.toBeNull();
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    // The opponent's Beginning Phase does not trigger a draw for p1.
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    // Normal draw for the turn plus Mushroom Pouch's draw.
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
  });

  it("does not draw without a facedown card at a battlefield", () => {
    const game = staged(false);
    game.apply({ type: "endTurn", seat: "p1" });
    settle(game);
    game.apply({ type: "endTurn", seat: "p2" });
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});
