import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, opponentsTurn, resolveAll, settle } from "./helpers";

const viktor = free("Viktor - Innovator");
const consult = free("Consult the Past");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(viktor, consult, sergeant);

describe("Viktor - Innovator: When you play a card on an opponent's turn, play a Recruit to your base.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Viktor - Innovator")).toBe(true);
  });

  it("plays one Recruit token when its controller plays a card on the opponent's turn, without looping on the token", () => {
    const game = makeGame(
      {
        p1: { base: [viktor.id], hand: [consult.id], mainDeck: [sergeant.id, sergeant.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(consult.id);
    settle(game);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(1);
    expect(game.state.chain.items).toEqual([]);
    expect(game.state.pendingTriggers).toEqual([]);
  });

  it("does not trigger on its controller's own turn", () => {
    const game = makeGame(
      {
        p1: { base: [viktor.id], hand: [consult.id], mainDeck: [sergeant.id, sergeant.id] },
        p2: { mainDeck: [sergeant.id] },
      },
      defs,
    );
    game.play(consult.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(0);
  });

  it("does not trigger when the opponent plays a card on their own turn", () => {
    const game = makeGame(
      {
        p1: { base: [viktor.id], mainDeck: [sergeant.id] },
        p2: { hand: [consult.id], mainDeck: [sergeant.id, sergeant.id] },
      },
      defs,
    );
    opponentsTurn(game);
    game.edit((draft) => {
      draft.chain.priority = "p2";
    });
    game.play(consult.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", "token:Recruit")).toHaveLength(0);
  });
});
