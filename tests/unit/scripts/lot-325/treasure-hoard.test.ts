import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, conquerWith, defsOf, decideYesNo, free, makeGame, namedIn } from "./helpers";

const hoard = free("Treasure Hoard");
const unit = free("Vanguard Sergeant");
const gold = free("Gold // Buff");
const defs = defsOf(hoard, unit, gold);

function conquer(yes: boolean, energy: number) {
  const game = makeGame({ p1: { base: [unit.id] } }, defs);
  becomeField(game, 0, "Treasure Hoard", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
  });
  conquerWith(game, [mine!], 0);
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") decideYesNo(game, yes);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  return game;
}

const golds = (game: ReturnType<typeof makeGame>) =>
  game.state.players.p1.base.filter((id) => game.state.cards[id]!.defId === "token:Gold");

describe("Treasure Hoard: When you conquer here, you may pay [1] to play a Gold gear token exhausted.", () => {
  it("is registered with the optional cost and Gold token", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Treasure Hoard")).toBe(true);
    expect(CARD_SCRIPTS["Treasure Hoard"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "playToken", token: "Gold", exhausted: true },
    });
  });

  it("pays [1] to play a Gold token exhausted; declining or lacking Energy plays none", () => {
    const paid = conquer(true, 1);
    expect(golds(paid)).toHaveLength(1);
    expect(paid.state.cards[golds(paid)[0]!]!.exhausted).toBe(true);
    expect(paid.state.runePools.p1.energy).toBe(0);

    const declined = conquer(false, 1);
    expect(golds(declined)).toHaveLength(0);
    expect(declined.state.runePools.p1.energy).toBe(1);

    const broke = conquer(true, 0);
    expect(golds(broke)).toHaveLength(0);
  });
});
