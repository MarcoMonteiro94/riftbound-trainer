import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const retreat = free("Retreat");
const sergeant = free("Vanguard Sergeant");
const rune = def("Mind Rune");
const defs = defsOf(retreat, sergeant, rune);

describe("Retreat: [Reaction]. Return a friendly unit to its owner's hand. Its owner channels 1 rune exhausted.", () => {
  it("is registered", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Retreat")).toBe(true);
  });

  it("returns a friendly unit and its owner channels 1 rune exhausted", () => {
    const game = makeGame(
      {
        p1: { hand: [retreat.id], base: [sergeant.id], runeDeck: [rune.id] },
        p2: { runeDeck: [rune.id] },
      },
      defs,
    );
    game.play(retreat.id);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", sergeant.id)).toHaveLength(0);
    const runes = namedIn(game, "p1", "base", rune.id);
    expect(runes).toHaveLength(1);
    expect(game.state.cards[runes[0]!]!.exhausted).toBe(true);
    expect(namedIn(game, "p2", "base", rune.id)).toHaveLength(0);
  });

  it("channels for the unit's owner, not its controller", () => {
    const game = makeGame(
      {
        p1: { hand: [retreat.id], runeDeck: [rune.id] },
        p2: { base: [sergeant.id], runeDeck: [rune.id, rune.id] },
      },
      defs,
    );
    const stolen = namedIn(game, "p2", "base", sergeant.id)[0]!;
    game.edit((draft) => {
      draft.players.p2.base = draft.players.p2.base.filter((id) => id !== stolen);
      draft.players.p1.base.push(stolen);
      draft.cards[stolen]!.controller = "p1";
    });
    game.play(retreat.id);
    resolveAll(game);
    // The unit goes to its owner's hand and its owner p2 channels.
    expect(namedIn(game, "p2", "hand", sergeant.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "hand", sergeant.id)).toHaveLength(0);
    const p2Runes = namedIn(game, "p2", "base", rune.id);
    expect(p2Runes).toHaveLength(1);
    expect(game.state.cards[p2Runes[0]!]!.exhausted).toBe(true);
    expect(namedIn(game, "p1", "base", rune.id)).toHaveLength(0);
  });

  it("is rejected with no friendly unit to return", () => {
    const game = makeGame({ p1: { hand: [retreat.id] }, p2: { base: [sergeant.id] } }, defs);
    expect(rejectionOf(() => game.play(retreat.id)).code).toBe("no_legal_targets");
  });
});
