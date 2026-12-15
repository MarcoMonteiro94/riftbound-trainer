import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, keywordsOf } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn } from "./helpers";

const card = free("Horns of the Dragon");
const defs = defsOf(card);
const providers = DEFAULT_RULES.effectProviders;

describe("Horns of the Dragon: [Tank].", () => {
  it("is registered with Tank", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Horns of the Dragon")).toBe(true);
    expect(CARD_SCRIPTS["Horns of the Dragon"]!.keywords).toEqual([{ id: "tank" }]);
  });

  it("carries Tank and 6 Might on the board", () => {
    const game = makeGame({ p1: { base: [card.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", card.id);
    expect(keywordsOf(game.state, game.defs, unit!, providers)).toEqual([{ id: "tank" }]);
    expect(game.defs[game.state.cards[unit!]!.defId]!.might).toBe(6);
  });
});
