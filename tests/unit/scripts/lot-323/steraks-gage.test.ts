import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { calmRune, def, defsOf, free, makeGame, namedIn, resolveAll } from "./helpers";

const card = free("Sterak's Gage");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit, calmRune);

describe("Sterak's Gage: [Quick-Draw]. [Equip] :rb_rune_calm:.", () => {
  it("is registered with Equip and the printed Quick-Draw timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sterak's Gage")).toBe(true);
    expect(CARD_SCRIPTS["Sterak's Gage"]!.keywords).toEqual([
      { id: "equip", value: { power: ["calm"] } },
    ]);
    expect(def("Sterak's Gage").keywords).toContainEqual({ id: "quickDraw" });
  });

  it("attaches to a friendly unit when played with Quick-Draw", () => {
    const game = makeGame({ p1: { hand: [card.id], base: [unit.id] } }, defs);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.play(card.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", card.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
  });

  it("also equips for one Calm power through its Equip ability", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.calm = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.runePools.p1.power.calm).toBe(0);
  });
});
