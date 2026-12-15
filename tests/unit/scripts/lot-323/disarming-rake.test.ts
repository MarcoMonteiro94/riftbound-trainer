import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, type Game } from "./helpers";

const rake = free("Disarming Rake");
const unit = free("Vanguard Sergeant");
const gear = free("Brutalizer");
const defs = defsOf(rake, unit, gear);

function playRake(game: Game, accept: boolean, pick?: string) {
  game.play(rake.id);
  let options: readonly string[] | undefined;
  let asked = false;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        options = decision.options as readonly string[];
        game.decide([pick ?? options[0]!]);
      } else if (decision.kind === "yesNo") {
        asked = true;
        game.decide(accept);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { options, asked };
  }
  throw new Error("The chain did not settle");
}

describe("Disarming Rake: When you play me, you may kill a gear.", () => {
  it("is registered with the optional play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Disarming Rake")).toBe(true);
    expect(CARD_SCRIPTS["Disarming Rake"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            { kind: "choose", filter: { type: "gear" }, count: { exact: 1 }, bind: "gear" },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    });
  });

  it("accepting kills the chosen gear; the options exclude units", () => {
    const game = makeGame(
      {
        p1: { hand: [rake.id], base: [gear.id, unit.id] },
        p2: { base: [gear.id, unit.id] },
      },
      defs,
    );
    const [ownGear] = namedIn(game, "p1", "base", gear.id);
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    const [enemyUnit] = namedIn(game, "p2", "base", unit.id);
    const { options, asked } = playRake(game, true, enemyGear);
    expect([...options!].sort()).toEqual([ownGear!, enemyGear!].sort());
    expect(options).not.toContain(enemyUnit);
    expect(asked).toBe(true);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(0);
    expect(namedIn(game, "p1", "base", gear.id)).toHaveLength(1);
  });

  it("declining leaves the gear on the board", () => {
    const game = makeGame({ p1: { hand: [rake.id] }, p2: { base: [gear.id] } }, defs);
    const [enemyGear] = namedIn(game, "p2", "base", gear.id);
    const { asked } = playRake(game, false, enemyGear);
    expect(asked).toBe(true);
    expect(namedIn(game, "p2", "base", gear.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "trash", gear.id)).toHaveLength(0);
  });

  it("plays without asking when there is no gear to kill", () => {
    const game = makeGame({ p1: { hand: [rake.id] }, p2: { base: [unit.id] } }, defs);
    const { asked } = playRake(game, true);
    expect(asked).toBe(false);
    expect(namedIn(game, "p1", "base", rake.id)).toHaveLength(1);
  });
});
