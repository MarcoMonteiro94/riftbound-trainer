import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const demolitionist = free("Noxian Demolitionist");
const cheapGear: CardDefinition = {
  id: "cheap-gear",
  name: "Cheap Gear",
  type: "gear",
  domains: ["body"],
  energyCost: 1,
  powerCost: [],
  tags: [],
};
const costlyGear: CardDefinition = {
  ...cheapGear,
  id: "costly-gear",
  name: "Costly Gear",
  energyCost: 2,
};
const defs = defsOf(demolitionist, cheapGear, costlyGear);

function conquer(game: Game) {
  const [unit] = namedIn(game, "p1", "base", demolitionist.id);
  game.apply({
    type: "standardMove",
    seat: "p1",
    unitIds: [unit!],
    destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
  });
  game.apply({ type: "passFocus", seat: "p1" });
  game.apply({ type: "passFocus", seat: "p2" });
  settle(game);
}

function laser(game: Game, accept: boolean) {
  for (let guard = 0; guard < 20; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision === null) {
      if (game.state.chain.items.length === 0) break;
      game.passBoth();
      continue;
    }
    if (decision.kind === "yesNo") {
      game.decide(accept);
      continue;
    }
    if (decision.kind === "chooseObjects") {
      game.decide([(decision.options as readonly string[])[0]!]);
      continue;
    }
    throw new Error(`Unexpected decision ${decision.kind}`);
  }
  resolveAll(game);
}

describe("Noxian Demolitionist: When I conquer, you may kill a gear with Energy cost no more than my Might.", () => {
  it("is registered with the conquer may, cost-vs-Might filter and kill", () => {
    expect(CARD_SCRIPTS["Noxian Demolitionist"]!.abilities[0]).toMatchObject({
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "gear", costAtMostMightOf: "self" },
              bind: "gear",
            },
            { kind: "kill", target: { bound: "gear" } },
          ],
        },
      },
    });
  });

  it("offers only gears whose Energy cost is at most its Might and kills the chosen one", () => {
    const game = makeGame(
      {
        p1: { base: [demolitionist.id, cheapGear.id, costlyGear.id] },
      },
      defs,
    );
    const [cheap] = namedIn(game, "p1", "base", cheapGear.id);
    const [costly] = namedIn(game, "p1", "base", costlyGear.id);
    conquer(game);
    laser(game, true);
    expect(game.state.cards[cheap!]).toBeUndefined();
    expect(game.state.cards[costly!]).toBeDefined();
    expect(namedIn(game, "p1", "trash", cheapGear.id)).toHaveLength(1);
  });

  it("declining leaves every gear alive", () => {
    const game = makeGame(
      {
        p1: { base: [demolitionist.id, cheapGear.id, costlyGear.id] },
      },
      defs,
    );
    const [cheap] = namedIn(game, "p1", "base", cheapGear.id);
    conquer(game);
    laser(game, false);
    expect(game.state.cards[cheap!]).toBeDefined();
  });

  it("does nothing when no gear has Energy cost at most its Might", () => {
    const game = makeGame(
      {
        p1: { base: [demolitionist.id, costlyGear.id] },
      },
      defs,
    );
    const [costly] = namedIn(game, "p1", "base", costlyGear.id);
    conquer(game);
    laser(game, true);
    expect(game.state.cards[costly!]).toBeDefined();
  });
});
