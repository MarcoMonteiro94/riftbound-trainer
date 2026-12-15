import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, rune } from "./helpers";

const sword = free("Long Sword");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(sword, sergeant, rune);

describe("Long Sword: [Quick-Draw]. [Equip] :rb_rune_fury:.", () => {
  it("is registered with Quick-Draw and Equip paid with one Fury power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Long Sword")).toBe(true);
    expect(CARD_SCRIPTS["Long Sword"]!.keywords).toContainEqual({
      id: "equip",
      value: { power: ["fury"] },
    });
    expect(def("Long Sword").keywords).toEqual([{ id: "quickDraw" }]);
  });

  it("Quick-Draw attaches it to a friendly unit when played", () => {
    const game = makeGame({ p1: { hand: [sword.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(sword.id);
    resolveAll(game);
    const [gear] = namedIn(game, "p1", "base", sword.id);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(game.state.cards[unit!]!.attachments).toEqual([gear]);
  });

  it("Equip attaches it to a friendly unit for Fury power", () => {
    const game = makeGame({ p1: { hand: [sword.id, sergeant.id] } }, defs);
    game.play(sword.id);
    resolveAll(game);
    game.play(sergeant.id);
    resolveAll(game);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    const [gear] = namedIn(game, "p1", "base", sword.id);
    expect(game.state.cards[gear!]!.attachedTo).toBeUndefined();
    game.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: gear!,
      abilityId: "kw:equip:0",
    });
    if (game.state.pendingDecision !== null) game.decide([unit!]);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(unit);
    expect(game.state.cards[unit!]!.attachments).toEqual([gear]);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("rejects Equip without Fury power or without a friendly unit", () => {
    const noPower = makeGame({ p1: { hand: [sword.id, sergeant.id] } }, defs);
    noPower.play(sword.id);
    resolveAll(noPower);
    noPower.play(sergeant.id);
    resolveAll(noPower);
    const [gear] = namedIn(noPower, "p1", "base", sword.id);
    expect(
      rejectionOf(() =>
        noPower.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");

    const empty = makeGame({ p1: { hand: [sword.id] } }, defs);
    empty.play(sword.id);
    resolveAll(empty);
    const [lonely] = namedIn(empty, "p1", "base", sword.id);
    empty.edit((draft) => {
      draft.runePools.p1.power.fury = 1;
    });
    expect(
      rejectionOf(() =>
        empty.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: lonely!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("no_legal_targets");
  });
});
