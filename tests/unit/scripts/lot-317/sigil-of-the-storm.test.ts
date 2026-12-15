import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  chaosRune,
  conquerWith,
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
} from "./helpers";

const sigil = free("Sigil of the Storm");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(sigil, sergeant, gust, chaosRune);

describe("Sigil of the Storm: When you conquer here, recycle one of your runes.", () => {
  it("is registered with the conquer trigger and recycle step", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sigil of the Storm")).toBe(true);
    expect(CARD_SCRIPTS["Sigil of the Storm"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [expect.objectContaining({ kind: "choose" }), { kind: "recycle" }],
      },
    });
  });

  it("offers only friendly runes and recycles the chosen one", () => {
    const game = makeGame(
      {
        p1: { base: [sergeant.id], runes: [chaosRune.id, chaosRune.id] },
        p2: { base: [], runes: [chaosRune.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Sigil of the Storm");
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    const mine = namedIn(game, "p1", "base", chaosRune.id);
    const [theirs] = namedIn(game, "p2", "base", chaosRune.id);
    conquerWith(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect([...optionsOf(game)].sort()).toEqual([...mine].sort());
    expect(optionsOf(game)).not.toContain(theirs);
    game.decide([mine[0]!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", chaosRune.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "runeDeck", chaosRune.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", chaosRune.id)).toHaveLength(1);
  });

  it("does nothing with no friendly rune", () => {
    const game = makeGame(
      {
        p1: { base: [sergeant.id] },
        p2: { runes: [chaosRune.id], mainDeck: Array<string>(6).fill(gust.id) },
      },
      defs,
    );
    becomeField(game, 0, "Sigil of the Storm");
    const [attacker] = namedIn(game, "p1", "base", sergeant.id);
    conquerWith(game, [attacker!]);
    settle(game);
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p2", "base", chaosRune.id)).toHaveLength(1);
  });
});
