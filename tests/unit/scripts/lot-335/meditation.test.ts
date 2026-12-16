import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const meditation = free("Meditation");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(meditation, sergeant, gust);

function handOfGust(game: ReturnType<typeof makeGame>) {
  return namedIn(game, "p1", "hand", gust.id).length;
}

describe("Meditation: [Reaction]. As an additional cost to play this, you may exhaust a friendly unit. If you do, draw 2. Otherwise, draw 1.", () => {
  it("is registered with Reaction timing, the optional exhaust cost and ifYouDid", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Meditation")).toBe(true);
    expect(meditation.keywords).toContainEqual({ id: "reaction" });
    expect(CARD_SCRIPTS["Meditation"]!.additionalCosts).toEqual([
      {
        id: "exhaust",
        optional: true,
        cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
      },
    ]);
    expect(CARD_SCRIPTS["Meditation"]!.effect).toMatchObject({
      kind: "ifYouDid",
      additional: "exhaust",
      then: { kind: "draw", amount: 2 },
      else: { kind: "draw", amount: 1 },
    });
  });

  it("exhausts a friendly unit to draw 2", () => {
    const game = makeGame(
      {
        p1: {
          hand: [meditation.id],
          base: [sergeant.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
    );
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(meditation.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[unit!]!.exhausted).toBe(true);
    expect(handOfGust(game)).toBe(2);
  });

  it("draws 1 when declined and does not offer an exhausted unit", () => {
    const declined = makeGame(
      {
        p1: {
          hand: [meditation.id],
          base: [sergeant.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
    );
    declined.play(meditation.id);
    declined.decide(false);
    resolveAll(declined);
    expect(namedIn(declined, "p1", "base", sergeant.id).length).toBe(1);
    expect(declined.state.cards[namedIn(declined, "p1", "base", sergeant.id)[0]!]!.exhausted).toBe(
      false,
    );
    expect(handOfGust(declined)).toBe(1);

    const exhausted = makeGame(
      {
        p1: {
          hand: [meditation.id],
          base: [sergeant.id],
          mainDeck: [gust.id, gust.id],
        },
      },
      defs,
    );
    const [spent] = namedIn(exhausted, "p1", "base", sergeant.id);
    exhausted.edit((draft) => void (draft.cards[spent!]!.exhausted = true));
    exhausted.play(meditation.id);
    expect(exhausted.state.pendingDecision).toBeNull();
    resolveAll(exhausted);
    expect(handOfGust(exhausted)).toBe(1);
  });
});
