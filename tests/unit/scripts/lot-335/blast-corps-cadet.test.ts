import { describe, expect, it } from "vitest";
import { moveCard } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, placeAt, resolveAll, settle } from "./helpers";

const cadet = free("Blast Corps Cadet");
const sergeant = free("Vanguard Sergeant");
const gear = free("Jagged Cutlass");
const defs = defsOf(cadet, sergeant, gear);

describe("Blast Corps Cadet: You may pay [1][fury] as an additional cost to play me. When you play me, if you paid the additional cost, deal 2 to a unit at a battlefield.", () => {
  it("is registered with the optional [1][fury] cost and the paid deal trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Blast Corps Cadet")).toBe(true);
    expect(CARD_SCRIPTS["Blast Corps Cadet"]!.additionalCosts).toEqual([
      { id: "fury", optional: true, cost: { energy: 1, power: ["fury"] } },
    ]);
    expect(CARD_SCRIPTS["Blast Corps Cadet"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "fury" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "target",
          },
          { kind: "deal", target: { bound: "target" }, amount: 2 },
        ],
      },
    });
  });

  it("deals 2 to a unit at a battlefield only when the additional cost is paid", () => {
    const game = makeGame(
      { p1: { hand: [cadet.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const [atField, inBase] = namedIn(game, "p2", "base", sergeant.id);
    placeAt(game, 0, "p2", [atField!]);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    game.play(cadet.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[atField!]!.damage).toBe(2);
    expect(game.state.cards[inBase!]!.damage ?? 0).toBe(0);
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);

    const unpaid = makeGame({ p1: { hand: [cadet.id] }, p2: { base: [sergeant.id] } }, defs);
    const [unpaidTarget] = namedIn(unpaid, "p2", "base", sergeant.id);
    placeAt(unpaid, 0, "p2", [unpaidTarget!]);
    unpaid.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    unpaid.play(cadet.id);
    unpaid.decide(false);
    resolveAll(unpaid);
    expect(unpaid.state.cards[unpaidTarget!]!.damage ?? 0).toBe(0);
  });

  it("does not ask for a target without a unit at a battlefield, and ignores gears", () => {
    const noTarget = makeGame({ p1: { hand: [cadet.id] } }, defs);
    noTarget.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    noTarget.play(cadet.id);
    noTarget.decide(true);
    resolveAll(noTarget);
    expect(namedIn(noTarget, "p1", "base", cadet.id)).toHaveLength(1);

    const withGear = makeGame(
      { p1: { hand: [cadet.id, gear.id] }, p2: { base: [sergeant.id, sergeant.id] } },
      defs,
    );
    const units = namedIn(withGear, "p2", "base", sergeant.id);
    const [item] = namedIn(withGear, "p1", "hand", gear.id);
    let moved = item!;
    withGear.edit((draft) => void (moved = moveCard(draft, item!, { zone: "base", seat: "p1" })));
    placeAt(withGear, 0, "p2", [moved, ...units]);
    withGear.edit((draft) => {
      draft.runePools.p1.energy = 1;
      draft.runePools.p1.power.fury = 1;
    });
    withGear.play(cadet.id);
    withGear.decide(true);
    settle(withGear);
    expect([...optionsOf(withGear)].sort()).toEqual([...units].sort());
    expect(optionsOf(withGear)).not.toContain(moved);
    withGear.decide([units[0]!]);
    resolveAll(withGear);
    expect(withGear.state.cards[units[0]!]!.damage).toBe(2);
  });
});
