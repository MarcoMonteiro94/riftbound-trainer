import { describe, expect, it } from "vitest";
import { HIDDEN_DEF_ID, hashState, projectState, type CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  defsOf,
  free,
  makeGame,
  namedIn,
  optionsOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const future = free("Promising Future");
const filler: CardDefinition = {
  id: "pf-filler",
  name: "PF Filler",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
};
const expensiveUnit: CardDefinition = {
  id: "pf-expensive",
  name: "PF Expensive Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 5,
  powerCost: [],
  might: 2,
  tags: [],
};
const powerUnit: CardDefinition = {
  id: "pf-power",
  name: "PF Power Unit",
  type: "unit",
  domains: ["fury"],
  energyCost: 4,
  powerCost: ["fury"],
  might: 3,
  tags: [],
};
const defs = defsOf(future, filler, expensiveUnit, powerUnit);

function staged(p2Power = 0) {
  const game = makeGame(
    {
      p1: {
        hand: [future.id],
        mainDeck: [filler.id, filler.id, expensiveUnit.id, filler.id, filler.id, filler.id],
      },
      p2: {
        mainDeck: [filler.id, powerUnit.id, filler.id, filler.id, filler.id, filler.id],
      },
    },
    defs,
  );
  game.edit((draft) => {
    draft.runePools.p2.power.fury = p2Power;
  });
  return game;
}

/** Answers each chooseObjects with the wanted card and each orderItems in order. */
function drive(game: Game, picks: { p1: string; p2: string }) {
  for (let guard = 0; guard < 160; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) {
      if (decision.kind === "chooseObjects") {
        const wanted = decision.seat === "p1" ? picks.p1 : picks.p2;
        expect(optionsOf(game)).toContain(wanted as never);
        game.decide([wanted]);
      } else if (decision.kind === "orderItems") {
        game.decide([...(decision.options as readonly string[])]);
      } else {
        throw new Error(`Unexpected decision ${decision.kind}`);
      }
      continue;
    }
    if (game.state.chain.items.length > 0) {
      game.passBoth();
      continue;
    }
    return;
  }
  throw new Error("The chain did not settle");
}

function idsOf(game: Game, defId: string): string[] {
  return Object.values(game.state.cards)
    .filter((card) => card.defId === defId)
    .map((card) => card.id);
}

describe("Promising Future: each player looks at the top 5, chooses one, recycles the rest, then starting with the next player plays those cards ignoring Energy costs.", () => {
  it("is registered with the look/choose/recycle pass and the play pass ordered from the opponent", () => {
    expect(CARD_SCRIPTS["Promising Future"]!.effect).toMatchObject({
      kind: "sequence",
      steps: [
        { kind: "eachPlayer", order: "turnPlayer" },
        { kind: "readLinked" },
        {
          kind: "eachPlayer",
          order: "opponent",
          step: {
            kind: "playCardFrom",
            from: "banishment",
            cost: { ignore: { energy: true } },
          },
        },
      ],
    });
  });

  it("looks at five, recycles four, and plays the chosen unit ignoring its Energy cost", () => {
    const game = staged();
    const p1Wanted = idsOf(game, expensiveUnit.id)[0]!;
    const p2Wanted = idsOf(game, powerUnit.id)[0]!;
    game.play(future.id);
    settle(game);
    // Turn Player looks first; the other seat's options are hidden from them.
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p1" });
    expect(optionsOf(game)).toHaveLength(5);
    game.decide([p1Wanted]);
    settle(game);
    // Recycling the four remaining looked cards asks their owner for the order.
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p1" });
    game.decide([...(game.state.pendingDecision!.options as readonly string[])]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects", seat: "p2" });
    expect(optionsOf(game)).toHaveLength(5);
    const p1View = projectState(game.state, "p1");
    expect(p1View.pendingDecision?.options).toEqual([null, null, null, null, null]);
    game.decide([p2Wanted]);
    settle(game);
    expect(game.state.pendingDecision).toMatchObject({ kind: "orderItems", seat: "p2" });
    game.decide([...(game.state.pendingDecision!.options as readonly string[])]);
    resolveAll(game);
    expect(namedIn(game, "p1", "base", expensiveUnit.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "mainDeck", filler.id)).toHaveLength(5);
    expect(namedIn(game, "p2", "base", powerUnit.id)).toHaveLength(0);
    // Unpaid Power: the banished card stays in Banishment.
    expect(namedIn(game, "p2", "banishment", powerUnit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "mainDeck", powerUnit.id)).toHaveLength(0);
    expect(game.state.runePools.p1.energy).toBe(0);
  });

  it("still requires Power: with Power in the pool the chosen card is played and Power is spent", () => {
    const game = staged(1);
    const p1Wanted = idsOf(game, expensiveUnit.id)[0]!;
    const p2Wanted = idsOf(game, powerUnit.id)[0]!;
    game.play(future.id);
    drive(game, { p1: p1Wanted, p2: p2Wanted });
    expect(namedIn(game, "p1", "base", expensiveUnit.id)).toHaveLength(1);
    expect(namedIn(game, "p2", "base", powerUnit.id)).toHaveLength(1);
    expect(game.state.runePools.p2.power.fury).toBe(0);
    expect(game.state.runePools.p2.energy).toBe(0);
  });

  it("keeps each player's hidden looked cards private", () => {
    const game = staged();
    const p1Wanted = idsOf(game, expensiveUnit.id)[0]!;
    const p2Wanted = idsOf(game, powerUnit.id)[0]!;
    game.play(future.id);
    settle(game);
    const p2View = projectState(game.state, "p1");
    for (const id of p2View.players.p2.mainDeck.slice(0, 5)) {
      expect(p2View.cards[id]?.defId).toBe(HIDDEN_DEF_ID);
    }
    drive(game, { p1: p1Wanted, p2: p2Wanted });
    const hidden = projectState(game.state, "p1");
    for (const id of game.state.players.p2.mainDeck) {
      expect(hidden.cards[id]).toBeUndefined();
    }
  });

  it("skips a player whose deck is empty", () => {
    const game = makeGame(
      {
        p1: { hand: [future.id], mainDeck: [expensiveUnit.id] },
        p2: { mainDeck: [] },
      },
      defs,
    );
    const wanted = idsOf(game, expensiveUnit.id)[0]!;
    game.play(future.id);
    settle(game);
    // Only one card to look at: the choice is automatic and no decision is asked.
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(namedIn(game, "p1", "base", expensiveUnit.id)).toHaveLength(1);
    void wanted;
  });

  it("produces the same final state hash for identical runs", () => {
    const run = () => {
      const game = staged();
      const p1Wanted = idsOf(game, expensiveUnit.id)[0]!;
      const p2Wanted = idsOf(game, powerUnit.id)[0]!;
      game.play(future.id);
      drive(game, { p1: p1Wanted, p2: p2Wanted });
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });
});
