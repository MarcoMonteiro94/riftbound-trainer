import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, driveWith, free, makeGame, namedIn, opponentsTurn } from "./helpers";

const clairvoyance = free("Clairvoyance");
const real = def("Clairvoyance");
const gust = free("Gust");
const defs = defsOf(clairvoyance, gust);

describe("Clairvoyance: [Reaction]. [Predict 5]. Draw 2.", () => {
  it("is registered with Reaction, Predict 5 and Draw 2", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Clairvoyance")).toBe(true);
    expect(real.keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Clairvoyance"]!.effect).toEqual({
      kind: "sequence",
      steps: [
        { kind: "predict", amount: 5 },
        { kind: "draw", amount: 2 },
      ],
    });
  });

  it("predicts the top 5 cards then draws 2, and can be played as a Reaction on the opponent's turn", () => {
    const game = makeGame(
      {
        p1: {
          hand: [clairvoyance.id],
          mainDeck: Array<string>(8).fill(gust.id),
        },
        p2: { mainDeck: Array<string>(8).fill(gust.id) },
      },
      defs,
    );
    opponentsTurn(game);
    game.play(clairvoyance.id);
    let predicted: readonly string[] = [];
    driveWith(game, (decision) => {
      if (decision.kind === "chooseObjects") {
        predicted = decision.options as readonly string[];
        return [];
      }
      if (decision.kind === "orderItems") return decision.options as string[];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(predicted).toHaveLength(5);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(game.state.players.p1.mainDeck).toHaveLength(6);
  });
});
