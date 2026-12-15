import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { DEFAULT_RULES, getMight, keywordsOf } from "@/lib/sim/engine";
import { defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const pairefant = free("Towering Pairofant");
const unit = free("Vanguard Sergeant");
const defs = defsOf(pairefant, unit);
const providers = DEFAULT_RULES.effectProviders;

describe("Towering Pairofant: [Assault]. If a unit died this turn, I enter ready.", () => {
  it("is registered with Assault and the conditional ready replacement", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Towering Pairofant")).toBe(true);
    expect(CARD_SCRIPTS["Towering Pairofant"]!.keywords).toEqual([{ id: "assault" }]);
    expect(CARD_SCRIPTS["Towering Pairofant"]!.abilities[0]).toMatchObject({
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    });
  });

  it("enters exhausted when no unit died and ready when a unit of either player died this turn", () => {
    const none = makeGame({ p1: { hand: [pairefant.id] } }, defs);
    none.play(pairefant.id);
    resolveAll(none);
    const [noneUnit] = namedIn(none, "p1", "base", pairefant.id);
    expect(none.state.cards[noneUnit!]!.exhausted).toBe(true);

    for (const died of ["p1", "p2"] as const) {
      const game = makeGame({ p1: { hand: [pairefant.id] } }, defs);
      game.edit((draft) => {
        draft.unitDeathsThisTurn[died] = 1;
      });
      game.play(pairefant.id);
      resolveAll(game);
      const [unitId] = namedIn(game, "p1", "base", pairefant.id);
      expect(game.state.cards[unitId!]!.exhausted, died).toBe(false);
      expect(keywordsOf(game.state, game.defs, unitId!, providers)).toEqual([
        { id: "assault", value: 1 },
      ]);
      expect(getMight(game.state, game.defs, unitId!, providers)).toBe(6);
    }
  });
});
