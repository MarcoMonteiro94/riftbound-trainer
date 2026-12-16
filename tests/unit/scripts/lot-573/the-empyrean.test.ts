import { describe, expect, it } from "vitest";
import { defsOf, driveWith, free, makeGame, namedIn, unitDef } from "./helpers";

const empyrean = free("The Empyrean");
const shown = unitDef("empyrean-shown", 3, { powerCost: ["mind", "mind"] });
const filler = unitDef("empyrean-filler", 1);
const defs = defsOf(empyrean, shown, filler);

function cast(show: boolean) {
  const game = makeGame(
    {
      p1: { hand: [empyrean.id, shown.id], mainDeck: Array<string>(6).fill(filler.id) },
    },
    defs,
  );
  const [pick] = namedIn(game, "p1", "hand", shown.id);
  const hand = game.state.players.p1.hand.length;
  game.play(empyrean.id);
  const seen: string[] = [];
  driveWith(game, (decision) => {
    seen.push(decision.kind);
    if (decision.kind === "yesNo") return show;
    const options = [...(decision.options as readonly string[])];
    return decision.kind === "orderItems"
      ? options
      : [options.includes(pick!) ? pick! : options[0]!];
  });
  return { game, hand, seen };
}

describe("The Empyrean: [Show Off] a card. When you play me, if you showed off a card, [Predict] equal to its Power cost, then draw 2.", () => {
  it("predicts and draws 2 when a card was shown off", () => {
    const { game, hand, seen } = cast(true);
    expect(game.state.players.p1.hand.length).toBe(hand - 1 + 2);
    expect(seen).toContain("chooseObjects");
  });

  it("does nothing extra when no card was shown off", () => {
    const { game, hand } = cast(false);
    expect(game.state.players.p1.hand.length).toBe(hand - 1);
  });
});
