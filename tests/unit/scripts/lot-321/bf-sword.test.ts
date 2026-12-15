import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const card = free("B.F. Sword");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("B.F. Sword: [Equip] [order].", () => {
  it("is registered with the Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "B.F. Sword")).toBe(true);
    expect(CARD_SCRIPTS["B.F. Sword"]!.keywords).toEqual([
      { id: "equip", value: { power: ["order"] } },
    ]);
  });

  it("pays [order] and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", card.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.order).toBe(0);
  });

  it("rejects Equip without a friendly unit or without Order power", () => {
    const lonely = makeGame({ p1: { base: [card.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(lonely, "p1", "base", card.id);
    lonely.edit((draft) => {
      draft.runePools.p1.power.order = 1;
    });
    expect(rejectionOf(() => activate(lonely, gear!)).code).toBe("no_legal_targets");

    const noPower = makeGame({ p1: { base: [card.id, unit.id] } }, defs);
    const [unpaid] = namedIn(noPower, "p1", "base", card.id);
    expect(rejectionOf(() => activate(noPower, unpaid!)).code).toBe("cannot_pay_cost");
  });
});
