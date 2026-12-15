import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const bow = free("Recurve Bow");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(bow, sergeant);

describe("Recurve Bow: [Equip] :rb_rune_fury:.", () => {
  it("is registered with Equip paid with one Fury power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Recurve Bow")).toBe(true);
    expect(CARD_SCRIPTS["Recurve Bow"]!.keywords).toContainEqual({
      id: "equip",
      value: { power: ["fury"] },
    });
  });

  it("attaches to a friendly unit for one Fury power", () => {
    const game = makeGame({ p1: { hand: [bow.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(bow.id);
    const [gear] = namedIn(game, "p1", "base", bow.id);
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

  it("rejects the Equip without Fury power", () => {
    const game = makeGame({ p1: { hand: [bow.id], base: [sergeant.id] } }, defs);
    game.play(bow.id);
    const [gear] = namedIn(game, "p1", "base", bow.id);
    expect(
      rejectionOf(() =>
        game.apply({
          type: "activateAbility",
          seat: "p1",
          sourceId: gear!,
          abilityId: "kw:equip:0",
        }),
      ).code,
    ).toBe("cannot_pay_cost");
  });
});
