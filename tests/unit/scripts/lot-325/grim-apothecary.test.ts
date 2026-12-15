import { describe, expect, it } from "vitest";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, placeAt } from "./helpers";

const card = free("Grim Apothecary");
const unit = free("Vanguard Sergeant");
const defs = defsOf(card, unit);

function play(yes: boolean, pick?: string) {
  const game = makeGame(
    {
      p1: { hand: [card.id], base: [unit.id, unit.id] },
      p2: { base: [unit.id, unit.id] },
    },
    defs,
  );
  const [mine, mineElsewhere] = namedIn(game, "p1", "base", unit.id);
  const [theirs, theirsBase] = namedIn(game, "p2", "base", unit.id);
  placeAt(game, 0, "p2", [theirs!]);
  placeAt(game, 0, "p1", [mine!]);
  placeAt(game, 1, "p1", [mineElsewhere!]);
  game.play(card.id);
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
        game.decide(yes);
      } else throw new Error(`Unexpected decision ${decision.kind}`);
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return {
      game,
      mine: mine!,
      mineElsewhere: mineElsewhere!,
      theirsBase: theirsBase!,
      options,
      asked,
    };
  }
  throw new Error("The chain did not settle");
}

describe("Grim Apothecary: [Ambush]. When you play me, you may return a friendly unit at a battlefield to its owner's hand.", () => {
  it("is registered with Ambush and the optional play trigger", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Grim Apothecary")).toBe(true);
    expect(CARD_SCRIPTS["Grim Apothecary"]!.keywords).toEqual([{ id: "ambush" }]);
    expect(CARD_SCRIPTS["Grim Apothecary"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "may" },
    });
  });

  it("may return a friendly unit at a battlefield; options exclude units at base and enemy units", () => {
    const { game, mine, mineElsewhere, theirsBase, options, asked } = play(true);
    expect(asked).toBe(true);
    expect([...options!].sort()).toEqual([mine, mineElsewhere].sort());
    expect(options).not.toContain(theirsBase);
    expect(namedIn(game, "p1", "hand", unit.id)).toHaveLength(1);
    expect(game.state.battlefields[0]!.units).not.toContain(mine);
  });

  it("declining returns nothing", () => {
    const { game, mine } = play(false);
    expect(game.state.battlefields[0]!.units).toContain(mine);
    expect(game.state.players.p1.hand).not.toContain(mine);
  });

  it("plays without asking when no friendly unit is at a battlefield", () => {
    const game = makeGame({ p1: { hand: [card.id], base: [unit.id] } }, defs);
    game.play(card.id);
    const asked = (() => {
      for (let guard = 0; guard < 40; guard++) {
        if (game.state.pendingDecision !== null) return true;
        if (game.state.chain.items.length === 0) return false;
        game.passBoth();
      }
      return false;
    })();
    expect(asked).toBe(false);
    expect(namedIn(game, "p1", "base", card.id)).toHaveLength(1);
  });
});
