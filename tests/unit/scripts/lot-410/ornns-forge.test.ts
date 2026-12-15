import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import { def, defsOf, free, makeGame, namedIn, resolveAll, settle, type Game } from "./helpers";

const forge = def("Ornn's Forge");
const filler = free("Gust");
const anchor = free("Vanguard Sergeant");

const gear = (id: string, name: string): CardDefinition => ({
  id,
  name,
  type: "gear",
  domains: [],
  energyCost: 2,
  powerCost: [],
  tags: [],
});

const gearA = gear("gear-a", "Test Gear A");
const gearB = gear("gear-b", "Test Gear B");
const gearC = gear("gear-c", "Test Gear C");

const goldMaker: CardDefinition = {
  id: "make-gold",
  name: "Make Gold",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
};

const makeGoldScript = {
  name: "Make Gold",
  abilities: [],
  effect: { kind: "playToken", token: "Gold", count: 1, location: "base" },
};

const defs = defsOf(forge, filler, anchor, gearA, gearB, gearC, goldMaker);

function setField(game: Game, controller: "p1" | "p2" | null) {
  const card = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.cards[card]!.defId = forge.id;
    draft.battlefields[0]!.controller = controller;
  });
}

function makeGameWith(setup: Parameters<typeof makeGame>[0], controller: "p1" | "p2" | null) {
  const base = {
    p1: {
      mainDeck: Array<string>(8).fill(filler.id),
      ...setup.p1,
      base: [anchor.id, ...(setup.p1?.base ?? [])],
    },
    p2: {
      mainDeck: Array<string>(8).fill(filler.id),
      ...setup.p2,
    },
  };
  const game = makeGame(base, defs, [makeGoldScript]);
  setField(game, controller);
  game.edit((draft) => {
    draft.victoryScore = 1_000_000;
    // Keep the battlefield controlled through Cleanups (no units -> control lost, 323.5).
    const [unitId] = draft.players.p1.base.filter((id) => draft.cards[id]!.defId === anchor.id);
    if (unitId !== undefined) {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== unitId);
      draft.battlefields[0]!.units.push(unitId);
    }
  });
  return game;
}

function endTurn(game: Game) {
  game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
  settle(game);
  for (let guard = 0; guard < 60 && game.state.turn.phase !== "main"; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) game.decide(decision.kind === "yesNo" ? true : []);
    else if (game.state.chain.items.length > 0) game.passBoth();
    else {
      // Walk any remaining pending decision/task by passing priority.
      if (game.state.chain.priority !== null) {
        game.apply({ type: "passPriority", seat: game.state.chain.priority });
      } else break;
    }
  }
  resolveAll(game);
}

describe("Ornn's Forge: the first friendly non-token gear played each turn costs [1] less.", () => {
  it("is registered with a first-played-this-turn modifier", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Ornn's Forge")).toBe(true);
    expect(CARD_SCRIPTS["Ornn's Forge"]!.abilities[0]).toMatchObject({
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            firstPlayedThisTurn: { type: "gear", token: false },
            discount: { amount: 1 },
          },
        },
      ],
    });
  });

  it("discounts the first gear by [1], and the second gear pays full cost", () => {
    const game = makeGameWith({ p1: { hand: [gearA.id, gearB.id] } }, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
    });
    game.play(gearA.id);
    expect(game.state.runePools.p1.energy).toBe(4);
    game.play(gearB.id);
    expect(game.state.runePools.p1.energy).toBe(2);
    expect(namedIn(game, "p1", "base", gearA.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "base", gearB.id)).toHaveLength(1);
  });

  it("does not count a token gear as the first, and resets each turn", () => {
    const game = makeGameWith({ p1: { hand: [goldMaker.id, gearA.id, gearB.id, gearC.id] } }, "p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 10;
    });
    game.play(goldMaker.id);
    resolveAll(game);
    const [token] = namedIn(game, "p1", "base", "token:Gold");
    expect(token).toBeDefined();
    game.play(gearA.id);
    expect(game.state.runePools.p1.energy).toBe(9);
    game.play(gearB.id);
    expect(game.state.runePools.p1.energy).toBe(7);

    endTurn(game);
    endTurn(game);
    expect(game.state.turn.turnPlayer).toBe("p1");
    game.edit((draft) => {
      draft.runePools.p1.energy = 5;
    });
    game.play(gearC.id);
    expect(game.state.runePools.p1.energy).toBe(4);
  });

  it("does not discount when the battlefield is uncontrolled or controlled by the opponent", () => {
    for (const controller of [null, "p2"] as const) {
      const game = makeGameWith({ p1: { hand: [gearA.id] } }, controller);
      game.edit((draft) => {
        draft.runePools.p1.energy = 5;
      });
      game.play(gearA.id);
      expect(game.state.runePools.p1.energy).toBe(3);
    }
  });
});
