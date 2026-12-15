import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, conquerWith, defsOf, decideYesNo, free, makeGame, namedIn } from "./helpers";

const temple = free("Sunken Temple");
const mighty = free("Towering Pairofant");
const sergeant = free("Vanguard Sergeant");
const gust = free("Gust");
const defs = defsOf(temple, mighty, sergeant, gust);

function conquer(unitDef: typeof mighty, yes: boolean, energy: number) {
  const game = makeGame(
    {
      p1: { base: [unitDef.id], mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Sunken Temple", null);
  const [mine] = namedIn(game, "p1", "base", unitDef.id);
  game.edit((draft) => {
    draft.runePools.p1.energy = energy;
  });
  conquerWith(game, [mine!], 0);
  let answered: boolean | undefined;
  for (let guard = 0; guard < 40; guard++) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "yesNo") answered = decideYesNo(game, yes);
      else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    break;
  }
  return { game, answered };
}

describe("Sunken Temple: When you conquer here with one or more [Mighty] units, you may pay [1] to draw 1.", () => {
  it("is registered with the Mighty conquer condition and optional cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Sunken Temple")).toBe(true);
    expect(CARD_SCRIPTS["Sunken Temple"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "draw", amount: 1 },
      trigger: {
        event: "scored",
        method: "conquer",
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "friendly", mighty: true },
          compare: { op: "gte", value: 1 },
        },
      },
    });
  });

  it("draws 1 when a Mighty unit conquers and you pay [1]; declining draws nothing", () => {
    const paid = conquer(mighty, true, 1);
    expect(paid.answered).toBe(true);
    expect(namedIn(paid.game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(paid.game.state.runePools.p1.energy).toBe(0);

    const declined = conquer(mighty, false, 1);
    expect(declined.answered).toBe(false);
    expect(namedIn(declined.game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(declined.game.state.runePools.p1.energy).toBe(1);
  });

  it("does not trigger for a non-Mighty unit", () => {
    const { game, answered } = conquer(sergeant, true, 1);
    expect(answered).toBeUndefined();
    expect(game.state.pendingDecision).toBeNull();
    expect(namedIn(game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
