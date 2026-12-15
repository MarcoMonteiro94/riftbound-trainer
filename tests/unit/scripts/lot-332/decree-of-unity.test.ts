import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, optionsOf, rejectionOf, resolveAll } from "./helpers";

const spell = free("Decree of Unity");
const chaosUnit = free("Bewitching Spirit");
const chaosGear = free("Cull");
const otherUnit = free("Daring Poro");
const defs = defsOf(spell, chaosUnit, chaosGear, otherUnit);

describe("Decree of Unity: Kill an enemy Chaos unit or gear.", () => {
  it("is registered with the enemy Chaos unit-or-gear filter and kill", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Decree of Unity")).toBe(true);
    expect(CARD_SCRIPTS["Decree of Unity"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          filter: { type: ["unit", "gear"], controller: "enemy", domain: "chaos" },
          count: { exact: 1 },
          bind: "target",
        },
        { kind: "kill", target: { bound: "target" } },
      ],
    });
  });

  it("kills the chosen enemy Chaos unit or gear and offers no other objects", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [chaosUnit.id] },
        p2: { base: [chaosUnit.id, chaosGear.id, otherUnit.id] },
      },
      defs,
    );
    const [friendlyChaos] = namedIn(game, "p1", "base", chaosUnit.id);
    const [enemyChaos] = namedIn(game, "p2", "base", chaosUnit.id);
    const [enemyGear] = namedIn(game, "p2", "base", chaosGear.id);
    const [nonChaos] = namedIn(game, "p2", "base", otherUnit.id);
    game.play(spell.id);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = optionsOf(game);
    expect([...options].sort()).toEqual([enemyChaos!, enemyGear!].sort());
    expect(options).not.toContain(friendlyChaos);
    expect(options).not.toContain(nonChaos);
    game.decide([enemyGear!]);
    resolveAll(game);
    expect(namedIn(game, "p2", "trash", chaosGear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", chaosUnit.id)).toHaveLength(1);
  });

  it("cannot be played without an enemy Chaos unit or gear", () => {
    const game = makeGame(
      {
        p1: { hand: [spell.id], base: [chaosUnit.id] },
        p2: { base: [otherUnit.id] },
      },
      defs,
    );
    expect(rejectionOf(() => game.play(spell.id)).code).toBe("no_legal_targets");
  });
});
