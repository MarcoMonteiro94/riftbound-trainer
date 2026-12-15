import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, toTrash } from "./helpers";

const engineer = free("Aspiring Engineer");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const defs = defsOf(engineer, unit, gear);

function stage() {
  const game = makeGame(
    {
      p1: { hand: [engineer.id, unit.id, gear.id, gear.id], base: [unit.id] },
      p2: { base: [gear.id] },
    },
    defs,
  );
  const [ownUnitInHand] = namedIn(game, "p1", "hand", unit.id);
  const [ownGearA, ownGearB] = namedIn(game, "p1", "hand", gear.id);
  const [enemyGear] = namedIn(game, "p2", "base", gear.id);
  const ownUnitTrashed = toTrash(game, ownUnitInHand!, "p1");
  const ownGearTrashed = toTrash(game, ownGearB!, "p1");
  const otherOwnGear = toTrash(game, ownGearA!, "p1");
  const enemyGearTrashed = toTrash(game, enemyGear!, "p2");
  return { game, ownUnitTrashed, ownGearTrashed, otherOwnGear, enemyGearTrashed };
}

describe("Aspiring Engineer: When you play me, return a gear from your trash to your hand.", () => {
  it("is registered with the play trigger returning a gear from your trash", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Aspiring Engineer")).toBe(true);
    expect(CARD_SCRIPTS["Aspiring Engineer"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", controller: "friendly", zone: "trash" },
            count: { exact: 1 },
            bind: "gear",
          },
          { kind: "returnToHand", target: { bound: "gear" } },
        ],
      },
    });
  });

  it("offers only gears in your trash and returns the chosen one", () => {
    const { game, ownUnitTrashed, ownGearTrashed, otherOwnGear, enemyGearTrashed } = stage();
    game.play(engineer.id);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    const options = game.state.pendingDecision!.options as readonly string[];
    expect([...options].sort()).toEqual([ownGearTrashed, otherOwnGear].sort());
    expect(options).not.toContain(ownUnitTrashed);
    expect(options).not.toContain(enemyGearTrashed);
    game.decide([ownGearTrashed]);
    resolveAll(game);
    expect(namedIn(game, "p1", "hand", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", unit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
  });

  it("does nothing when there is no gear in your trash", () => {
    const game = makeGame({ p1: { hand: [engineer.id, gear.id] }, p2: { base: [gear.id] } }, defs);
    game.play(engineer.id);
    resolveAll(game);
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "base", engineer.id)).toHaveLength(1);
  });
});
