import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt, rejectionOf, resolveAll } from "./helpers";

const xerath = free("Xerath - Freed");
const unit = free("Vanguard Sergeant");
const defs = defsOf(xerath, unit);

function activate(game: ReturnType<typeof makeGame>, unitId: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: unitId as never,
    abilityId: "dealThreeAtBattlefield",
  });
}

describe("Xerath - Freed: :rb_rune_fury:, :rb_exhaust:: Deal 3 to a unit. Use this ability only while I'm at a battlefield.", () => {
  it("is registered with the battlefield condition and the 3 damage effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Xerath - Freed")).toBe(true);
    expect(CARD_SCRIPTS["Xerath - Freed"]!.abilities[0]).toMatchObject({
      kind: "activated",
      condition: { kind: "source", filter: { type: "unit", location: "battlefield" } },
      cost: { power: ["fury"], exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "deal", amount: 3 },
        ],
      },
    });
  });

  it("exhausts and pays Fury to deal 3 to a chosen unit while at a battlefield", () => {
    const game = makeGame({ p1: { base: [xerath.id] }, p2: { base: [unit.id] } }, defs);
    const [xid] = namedIn(game, "p1", "base", xerath.id);
    const [enemy] = namedIn(game, "p2", "base", unit.id);
    placeAt(game, 0, "p1", [xid!]);
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    activate(game, xid!);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    game.decide([enemy!]);
    resolveAll(game);
    expect(game.state.cards[enemy!]!.damage).toBe(3);
    expect(game.state.cards[xid!]!.exhausted).toBe(true);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("cannot be activated at the base or without Fury power, and needs a target", () => {
    const atBase = makeGame({ p1: { base: [xerath.id] }, p2: { base: [unit.id] } }, defs);
    const [xid] = namedIn(atBase, "p1", "base", xerath.id);
    atBase.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    expect(rejectionOf(() => activate(atBase, xid!)).code).toBe("condition_not_met");

    const noFury = makeGame({ p1: { base: [xerath.id] }, p2: { base: [unit.id] } }, defs);
    const [solo] = namedIn(noFury, "p1", "base", xerath.id);
    placeAt(noFury, 0, "p1", [solo!]);
    expect(rejectionOf(() => activate(noFury, solo!)).code).toBe("cannot_pay_cost");
  });
});
