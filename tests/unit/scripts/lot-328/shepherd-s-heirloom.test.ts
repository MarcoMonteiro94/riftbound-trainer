import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, rejectionOf, resolveAll, type Game } from "./helpers";

const heirloom = free("Shepherd's Heirloom");
const unit = free("Vanguard Sergeant");
const defs = defsOf(heirloom, unit);

function activate(game: Game, gear: string) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId: gear as never,
    abilityId: "kw:equip:0",
  });
}

describe("Shepherd's Heirloom: When you play this, gain 1 XP. [Equip] — Spend 1 XP.", () => {
  it("is registered with the play XP trigger and Equip for 1 XP", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Shepherd's Heirloom")).toBe(true);
    expect(CARD_SCRIPTS["Shepherd's Heirloom"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "gainXp", amount: 1 },
    });
    expect(CARD_SCRIPTS["Shepherd's Heirloom"]!.keywords).toEqual([
      { id: "equip", value: { spendXp: 1 } },
    ]);
  });

  it("gains 1 XP when played", () => {
    const game = makeGame({ p1: { hand: [heirloom.id] } }, defs);
    game.play(heirloom.id);
    resolveAll(game);
    expect(game.state.players.p1.xp).toBe(1);
    expect(namedIn(game, "p1", "base", heirloom.id)).toHaveLength(1);
  });

  it("spends 1 XP to attach to a friendly unit", () => {
    const game = makeGame({ p1: { base: [heirloom.id, unit.id] } }, defs);
    const [gear] = namedIn(game, "p1", "base", heirloom.id);
    const [target] = namedIn(game, "p1", "base", unit.id);
    game.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    activate(game, gear!);
    resolveAll(game);
    expect(game.state.cards[gear!]!.attachedTo).toBe(target);
    expect(game.state.cards[target!]!.attachments).toEqual([gear]);
    expect(game.state.players.p1.xp).toBe(0);
  });

  it("cannot pay without XP or choose a target without a friendly unit", () => {
    const noXp = makeGame({ p1: { base: [heirloom.id, unit.id] } }, defs);
    const [gear] = namedIn(noXp, "p1", "base", heirloom.id);
    expect(rejectionOf(() => activate(noXp, gear!)).code).toBe("cannot_pay_cost");

    const noUnit = makeGame({ p1: { base: [heirloom.id] } }, defs);
    const [alone] = namedIn(noUnit, "p1", "base", heirloom.id);
    noUnit.edit((draft) => {
      draft.players.p1.xp = 1;
    });
    expect(rejectionOf(() => activate(noUnit, alone!)).code).toBe("no_legal_targets");
  });
});
