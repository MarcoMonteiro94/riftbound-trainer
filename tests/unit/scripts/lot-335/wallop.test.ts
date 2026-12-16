import { describe, expect, it } from "vitest";
import type { CardInstanceId } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const wallop = def("Wallop");
const sergeant = free("Vanguard Sergeant");
const gear = free("Jagged Cutlass");
const defs = defsOf(wallop, sergeant, gear);

function activateBuff(game: ReturnType<typeof makeGame>, cardId: CardInstanceId) {
  game.edit((draft) => {
    draft.cards[cardId]!.counters = { buff: 1 };
  });
}

describe("Wallop: [Action]. As you play this, you may spend a buff as an additional cost. If you do, ignore this spell's cost. Ready a unit.", () => {
  it("is registered with the optional buff cost and printed Action timing", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Wallop")).toBe(true);
    expect(wallop.keywords).toContainEqual({ id: "action" });
    expect(CARD_SCRIPTS["Wallop"]!.additionalCosts).toEqual([
      {
        id: "buff",
        optional: true,
        cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
        paid: [{ ignore: { all: true } }],
      },
    ]);
  });

  it("spends a buff to ignore its cost and readies the chosen unit", () => {
    const game = makeGame(
      { p1: { hand: [wallop.id], base: [sergeant.id] }, p2: { base: [sergeant.id] } },
      defs,
    );
    const [buffed] = namedIn(game, "p1", "base", sergeant.id);
    const [enemy] = namedIn(game, "p2", "base", sergeant.id);
    activateBuff(game, buffed!);
    game.edit((draft) => {
      draft.cards[buffed!]!.exhausted = true;
      draft.cards[enemy!]!.exhausted = true;
    });
    game.play(wallop.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...(game.state.pendingDecision!.options as readonly string[])].sort()).toEqual(
      [buffed!, enemy!].sort(),
    );
    game.decide([enemy!]);
    expect(game.state.pendingDecision).toMatchObject({ kind: "yesNo" });
    game.decide(true);
    resolveAll(game);
    expect(game.state.cards[buffed!]!.counters).toBeUndefined();
    expect(game.state.cards[enemy!]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("pays its cost when the buff is declined or none is available", () => {
    const declined = makeGame({ p1: { hand: [wallop.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(declined, "p1", "base", sergeant.id);
    activateBuff(declined, unit!);
    declined.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.cards[unit!]!.exhausted = true;
    });
    declined.play(wallop.id);
    declined.decide(false);
    resolveAll(declined);
    expect(declined.state.cards[unit!]!.exhausted).toBe(false);
    expect(declined.state.cards[unit!]!.counters).toEqual({ buff: 1 });
    expect(declined.state.runePools.p1.energy).toBe(0);

    const none = makeGame({ p1: { hand: [wallop.id], base: [sergeant.id] } }, defs);
    const [ready] = namedIn(none, "p1", "base", sergeant.id);
    none.edit((draft) => {
      draft.runePools.p1.energy = 2;
      draft.cards[ready!]!.exhausted = true;
    });
    none.play(wallop.id);
    expect(none.state.pendingDecision).toBeNull();
    resolveAll(none);
    expect(none.state.cards[ready!]!.exhausted).toBe(false);
    expect(none.state.runePools.p1.energy).toBe(0);
  });

  it("cannot be played without a unit, and does not offer gear as a target", () => {
    const empty = makeGame({ p1: { hand: [wallop.id] } }, defs);
    expect(rejectionOf(() => empty.play(wallop.id)).code).toBe("no_legal_targets");

    const withGear = makeGame(
      { p1: { hand: [wallop.id], base: [sergeant.id, sergeant.id, gear.id] } },
      defs,
    );
    const units = namedIn(withGear, "p1", "base", sergeant.id);
    const [item] = namedIn(withGear, "p1", "base", gear.id);
    withGear.edit((draft) => void (draft.runePools.p1.energy = 2));
    withGear.play(wallop.id);
    expect([...(withGear.state.pendingDecision!.options as readonly string[])].sort()).toEqual(
      [...units].sort(),
    );
    expect(withGear.state.pendingDecision!.options).not.toContain(item);
  });
});
