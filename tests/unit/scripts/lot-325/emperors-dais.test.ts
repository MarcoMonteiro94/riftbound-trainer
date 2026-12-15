import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  becomeField,
  conquerWith,
  defsOf,
  decideYesNo,
  free,
  makeGame,
  namedIn,
  type Game,
} from "./helpers";

const dais = free("Emperor's Dais");
const unit = free("Vanguard Sergeant");
const defs = defsOf(dais, unit);

function conquer(yes: boolean, energy: number) {
  const game = makeGame({ p1: { base: [unit.id] } }, defs);
  becomeField(game, 0, "Emperor's Dais", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  game.edit((draft) => {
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
    return { game, mine: mine! };
  }
  throw new Error("The chain did not settle");
}

const sandSoldiers = (game: Game) =>
  game.state.battlefields[0]!.units.filter(
    (id) => game.state.cards[id]!.defId === "token:Sand Soldier",
  );

describe("Emperor's Dais: When you conquer here, you may pay [1] and return a unit you control here to its owner's hand. If you do, play a 2 Might Sand Soldier unit token here.", () => {
  it("is registered with a conquer-here trigger and payToDo", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Emperor's Dais")).toBe(true);
    expect(CARD_SCRIPTS["Emperor's Dais"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", player: "you", here: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "payToDo", cost: { energy: 1 } },
          {
            kind: "ifYouDid",
            then: { kind: "playToken", token: "Sand Soldier", location: "here" },
          },
        ],
      },
    });
  });

  it("pays [1], returns the unit and plays a 2 Might Sand Soldier token here", () => {
    const { game, mine } = conquer(true, 1);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).not.toContain(mine);
    expect(sandSoldiers(game)).toHaveLength(1);
    expect(game.defs["token:Sand Soldier"]!.might).toBe(2);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("declining or being unable to pay returns nothing and plays no token", () => {
    const declined = conquer(false, 1);
    expect(namedIn(declined.game, "p1", "hand", unit.id)).toHaveLength(0);
    expect(declined.game.state.battlefields[0]!.units).toContain(declined.mine);
    expect(declined.game.state.runePools.p1.energy).toBe(1);
    expect(sandSoldiers(declined.game)).toHaveLength(0);

    const broke = conquer(true, 0);
    expect(broke.game.state.battlefields[0]!.units).toContain(broke.mine);
    expect(sandSoldiers(broke.game)).toHaveLength(0);
  });
});
