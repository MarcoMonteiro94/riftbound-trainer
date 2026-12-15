import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { becomeField, conquerWith, decideYesNo, defsOf, free, makeGame, namedIn } from "./helpers";

const sands = free("Protective Sands");
const unit = free("Vanguard Sergeant");
const rune = free("Fury Rune");
const gust = free("Gust");
const defs = defsOf(sands, unit, rune, gust);

function conquer(yes: boolean, energy: number, runes = 4) {
  const game = makeGame(
    {
      p1: {
        base: [unit.id],
        runes: Array.from({ length: runes }, () => rune.id),
        mainDeck: Array<string>(5).fill(gust.id),
      },
      p2: { mainDeck: Array<string>(5).fill(gust.id) },
    },
    defs,
  );
  becomeField(game, 0, "Protective Sands", null);
  const [mine] = namedIn(game, "p1", "base", unit.id);
  game.edit((draft) => void (draft.runePools.p1.energy = energy));
  conquerWith(game, [mine!], 0);
  let answered: boolean | undefined;
  for (let guard = 0; guard < 40; guard += 1) {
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
    return { game, answered };
  }
  throw new Error("The chain did not settle");
}

describe("Protective Sands: When you conquer here, if you control 4 or fewer runes, you may pay [1] to draw 1.", () => {
  it("is registered with the rune-count condition and optional cost", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Protective Sands")).toBe(true);
    expect(CARD_SCRIPTS["Protective Sands"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      optional: true,
      cost: { energy: 1 },
      effect: { kind: "draw", amount: 1 },
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        here: true,
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "lte", value: 4 },
        },
      },
    });
  });

  it("draws 1 when you pay [1] with 4 or fewer runes; declining draws nothing", () => {
    const paid = conquer(true, 1, 4);
    expect(paid.answered).toBe(true);
    expect(namedIn(paid.game, "p1", "hand", gust.id)).toHaveLength(1);
    expect(paid.game.state.runePools.p1.energy).toBe(0);

    const declined = conquer(false, 1, 4);
    expect(declined.answered).toBe(false);
    expect(namedIn(declined.game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(declined.game.state.runePools.p1.energy).toBe(1);
  });

  it("does not trigger with 5 runes or without [1]", () => {
    const many = conquer(true, 1, 5);
    expect(many.answered).toBeUndefined();
    expect(namedIn(many.game, "p1", "hand", gust.id)).toHaveLength(0);
    expect(many.game.state.runePools.p1.energy).toBe(1);

    const broke = conquer(false, 0, 4);
    expect(broke.answered).toBe(false);
    expect(namedIn(broke.game, "p1", "hand", gust.id)).toHaveLength(0);
  });
});
