import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, drive, free, makeGame, namedIn } from "./helpers";

const stalker = free("Evershade Stalker");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(stalker, sergeant, gust);

describe("Evershade Stalker: When you play me, discard 1, then draw 1.", () => {
  it("is registered with the play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Evershade Stalker")).toBe(true);
    expect(CARD_SCRIPTS["Evershade Stalker"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "sequence" },
    });
  });

  it("asks which card to discard and draws 1", () => {
    const game = makeGame(
      {
        p1: {
          hand: [stalker.id, sergeant.id, gust.id],
          mainDeck: [gust.id, sergeant.id, sergeant.id, sergeant.id],
        },
      },
      defs,
    );
    const [discarded] = namedIn(game, "p1", "hand", sergeant.id);
    game.play(stalker.id);
    drive(game, (decision) => {
      if (decision.kind === "chooseObjects") return [discarded!];
      throw new Error(`Unexpected decision ${decision.kind}`);
    });
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(2);
    expect(namedIn(game, "p1", "base", stalker.id)).toHaveLength(1);
  });

  it("draws 1 with an empty hand after being played", () => {
    const game = makeGame(
      { p1: { hand: [stalker.id], mainDeck: [gust.id, sergeant.id, sergeant.id] } },
      defs,
    );
    game.play(stalker.id);
    drive(game, () => {
      throw new Error("Unexpected decision");
    });
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });

  it("still asks with a single card in hand", () => {
    const game = makeGame({ p1: { hand: [stalker.id, sergeant.id], mainDeck: [gust.id] } }, defs);
    game.play(stalker.id);
    // A sole legal option is taken without a decision.
    drive(game, () => {
      throw new Error("Unexpected decision");
    });
    expect(namedIn(game, "p1", "trash", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(1);
  });
});
