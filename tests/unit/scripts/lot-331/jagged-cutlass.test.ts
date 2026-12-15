import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const cutlass = free("Jagged Cutlass");
const real = def("Jagged Cutlass");
const unit = free("Vanguard Sergeant");
const defs = defsOf(cutlass, unit);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "kw:equip:0",
  });
}

describe("Jagged Cutlass: [Equip] :rb_rune_body:.", () => {
  it("is registered with the Body Equip cost and printed 3 Energy", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Jagged Cutlass")).toBe(true);
    expect(CARD_SCRIPTS["Jagged Cutlass"]!.keywords).toEqual([
      { id: "equip", value: { power: ["body"] } },
    ]);
    expect(real.energyCost).toBe(3);
  });

  it("pays one Body power and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [cutlass.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", cutlass.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => void (draft.runePools.p1.power.body = 1));
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.body).toBe(0);
  });

  it("rejects without Body power or without a friendly unit", () => {
    const noPower = makeGame({ p1: { base: [cutlass.id, unit.id] } }, defs);
    const [unpaid] = namedIn(noPower, "p1", "base", cutlass.id);
    expect(rejectionOf(() => activate(noPower, unpaid!)).code).toBe("cannot_pay_cost");

    const lonely = makeGame({ p1: { base: [cutlass.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(lonely, "p1", "base", cutlass.id);
    lonely.edit((draft) => void (draft.runePools.p1.power.body = 1));
    expect(rejectionOf(() => activate(lonely, gear!)).code).toBe("no_legal_targets");
  });
});
