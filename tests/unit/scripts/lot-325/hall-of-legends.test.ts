import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, conquerWith, defsOf, decideYesNo, free, makeGame, namedIn } from "./helpers";

const hall = free("Hall of Legends");
const unit = free("Vanguard Sergeant");
const legend = free("Annie - Dark Child");
const defs = defsOf(hall, unit, legend);

function conquer(yes: boolean, energy: number) {
  const game = makeGame({ p1: { base: [unit.id], legend: legend.id } }, defs);
  becomeField(game, 0, "Hall of Legends", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  const [leg] = namedIn(game, "p1", "legendZone", legend.id);
  game.edit((draft) => {
    draft.cards[leg!]!.exhausted = true;
    draft.runePools.p1.energy = energy;
  });
  conquerWith(game, [mine!], 0);
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") decideYesNo(game, yes);
      else if (decision.kind === "chooseObjects") game.decide([mine!]);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return { game, leg: leg! };
  }
  throw new Error("The chain did not settle");
}

describe("Hall of Legends: When you conquer here, you may pay [1] to ready your legend.", () => {
  it("is registered with the optional cost and legend ready effect", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Hall of Legends")).toBe(true);
    expect(CARD_SCRIPTS["Hall of Legends"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "ready", target: { type: "legend", controller: "friendly" } },
    });
  });

  it("pays [1] to ready the legend; declining leaves it exhausted", () => {
    const paid = conquer(true, 1);
    expect(paid.game.state.cards[paid.leg]!.exhausted).toBe(false);
    expect(paid.game.state.runePools.p1.energy).toBe(0);

    const declined = conquer(false, 1);
    expect(declined.game.state.cards[declined.leg]!.exhausted).toBe(true);
    expect(declined.game.state.runePools.p1.energy).toBe(1);
  });

  it("does nothing without [1] and does not ready an enemy legend", () => {
    const broke = conquer(true, 0);
    expect(broke.game.state.cards[broke.leg]!.exhausted).toBe(true);

    const game = makeGame(
      { p1: { base: [unit.id], legend: legend.id }, p2: { legend: legend.id } },
      defs,
    );
    becomeField(game, 0, "Hall of Legends", null);
    const [mine] = namedIn(game, "p1", "base", unit.id);
    const [mineLegend] = namedIn(game, "p1", "legendZone", legend.id);
    const [enemyLegend] = namedIn(game, "p2", "legendZone", legend.id);
    game.edit((draft) => {
      draft.cards[mineLegend!]!.exhausted = true;
      draft.cards[enemyLegend!]!.exhausted = true;
      draft.runePools.p1.energy = 0;
    });
    conquerWith(game, [mine!], 0);
    for (let guard = 0; guard < 40; guard++) {
      const decision = game.state.pendingDecision;
      if (decision !== null) {
        if (decision.kind === "yesNo") decideYesNo(game, false);
        else throw new Error(`Unexpected decision ${decision.kind}`);
        continue;
      }
      if (game.state.chain.items.length > 0) {
        game.passBoth();
        continue;
      }
      break;
    }
    expect(game.state.cards[mineLegend!]!.exhausted).toBe(true);
    expect(game.state.cards[enemyLegend!]!.exhausted).toBe(true);
  });
});
