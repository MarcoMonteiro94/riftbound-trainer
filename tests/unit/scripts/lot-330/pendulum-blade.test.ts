import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const blade = free("Pendulum Blade");
const unit = free("Vanguard Sergeant");
const defs = defsOf(blade, unit);

function activate(game: ReturnType<typeof makeGame>, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear,
    abilityId: "kw:equip:0",
  });
}

describe("Pendulum Blade: [Equip] :rb_rune_fury:.", () => {
  it("is registered with the Fury Equip cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Pendulum Blade")).toBe(true);
    expect(CARD_SCRIPTS["Pendulum Blade"]!.keywords).toEqual([
      { id: "equip", value: { power: ["fury"] } },
    ]);
  });

  it("pays one Fury power and attaches to the chosen friendly unit", () => {
    const game = makeGame({ p1: { base: [blade.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", blade.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    activate(game, gear!);
    if (game.state.pendingDecision !== null) game.decide([target!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.fury ?? 0).toBe(0);
  });

  it("rejects without Fury power or without a friendly unit", () => {
    const noPower = makeGame({ p1: { base: [blade.id, unit.id] } }, defs);
    const [unpaid] = namedIn(noPower, "p1", "base", blade.id);
    expect(rejectionOf(() => activate(noPower, unpaid!)).code).toBe("cannot_pay_cost");

    const lonely = makeGame({ p1: { base: [blade.id] }, p2: { base: [unit.id] } }, defs);
    const [gear] = namedIn(lonely, "p1", "base", blade.id);
    lonely.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    expect(rejectionOf(() => activate(lonely, gear!)).code).toBe("no_legal_targets");
  });
});
