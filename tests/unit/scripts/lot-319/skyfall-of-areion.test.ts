import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll } from "./helpers";

const skyfall = free("Skyfall of Areion");
const sergeant = free("Vanguard Sergeant");
const defs = defsOf(skyfall, sergeant);

describe("Skyfall of Areion: [Equip] [1][fury].", () => {
  it("is registered with Equip paid with 1 Energy and one Fury power", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Skyfall of Areion")).toBe(true);
    expect(CARD_SCRIPTS["Skyfall of Areion"]!.keywords).toContainEqual({
      id: "equip",
      value: { energy: 1, power: ["fury"] },
    });
  });

  it("attaches to a friendly unit for 1 Energy and one Fury power", () => {
    const game = makeGame({ p1: { hand: [skyfall.id], base: [sergeant.id] } }, defs);
    const [unit] = namedIn(game, "p1", "base", sergeant.id);
    game.play(skyfall.id);
    const [gear] = namedIn(game, "p1", "base", skyfall.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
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
    expect(game.state.runePools.p1.energy).toBe(0);
    expect(game.state.runePools.p1.power.fury).toBe(0);
  });

  it("rejects the Equip when Energy or Fury power is missing", () => {
    const game = makeGame({ p1: { hand: [skyfall.id], base: [sergeant.id] } }, defs);
    game.play(skyfall.id);
    const [gear] = namedIn(game, "p1", "base", skyfall.id);
    game.edit((draft) => {
      draft.runePools.p1.energy = 1;
    });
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
