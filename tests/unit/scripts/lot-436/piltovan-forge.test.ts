import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import { CARD_SCRIPTS } from "@/lib/sim/scripts/cards";
import {
  def,
  defsOf,
  free,
  makeGame,
  namedIn,
  rejectionOf,
  resolveAll,
  settle,
  type Game,
} from "./helpers";

const forge = def("Piltovan Forge");
const filler = free("Gust");
const anchor = free("Vanguard Sergeant");

const gear = (id: string, name: string): CardDefinition => ({
  id,
  name,
  type: "gear",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [
    {
      id: "act",
      kind: "activated",
      cost: { energy: 2 },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
});

const unitWithAbility: CardDefinition = {
  id: "unit-with-ability",
  name: "Unit With Ability",
  type: "unit",
  domains: [],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  abilities: [
    {
      id: "act",
      kind: "activated",
      cost: { energy: 2 },
      effect: { kind: "gainXp", amount: 1 },
    },
  ],
};

const gearA = gear("forge-gear-a", "Forge Gear A");
const gearB = gear("forge-gear-b", "Forge Gear B");
const defs = defsOf(forge, filler, anchor, gearA, gearB, unitWithAbility);

function setField(game: Game, controller: "p1" | "p2" | null) {
  const card = game.state.battlefields[0]!.card;
  game.edit((draft) => {
    draft.cards[card]!.defId = forge.id;
    draft.battlefields[0]!.controller = controller;
  });
}

function stage(setup: Parameters<typeof makeGame>[0], controller: "p1" | "p2" | null = "p1") {
  const game = makeGame(
    {
      p1: {
        mainDeck: Array<string>(8).fill(filler.id),
        ...setup.p1,
        base: [anchor.id, ...(setup.p1?.base ?? [])],
      },
      p2: {
        mainDeck: Array<string>(8).fill(filler.id),
        ...setup.p2,
      },
    },
    defs,
  );
  setField(game, controller);
  game.edit((draft) => {
    draft.victoryScore = 1_000_000;
    const [unitId] = draft.players.p1.base.filter((id) => draft.cards[id]!.defId === anchor.id);
    if (unitId !== undefined) {
      draft.players.p1.base = draft.players.p1.base.filter((id) => id !== unitId);
      draft.battlefields[0]!.units.push(unitId);
    }
  });
  return game;
}

function activate(game: Game, sourceId: string, seat: "p1" | "p2" = "p1") {
  return game.apply({ type: "activateAbility", seat, sourceId, abilityId: "act" });
}

function endTurn(game: Game) {
  game.apply({ type: "endTurn", seat: game.state.turn.turnPlayer });
  settle(game);
  for (let guard = 0; guard < 60 && game.state.turn.phase !== "main"; guard += 1) {
    const decision = game.state.pendingDecision;
    if (decision !== null) game.decide(decision.kind === "yesNo" ? true : []);
    else if (game.state.chain.items.length > 0) game.passBoth();
    else if (game.state.chain.priority !== null) {
      game.apply({ type: "passPriority", seat: game.state.chain.priority });
    } else break;
  }
  resolveAll(game);
}

describe("Piltovan Forge: While you control this battlefield, the first friendly gear activated ability played each turn costs [1] less.", () => {
  it("is registered with the first gear-ability modifier", () => {
    expect(Object.hasOwn(CARD_SCRIPTS, "Piltovan Forge")).toBe(true);
    expect(CARD_SCRIPTS["Piltovan Forge"]!.abilities[0]).toMatchObject({
      kind: "passive",
      condition: { kind: "source", filter: { type: "battlefield", controller: "friendly" } },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            appliesTo: "activated",
            firstPlayedThisTurn: { type: "gear", controller: "friendly" },
            discount: { amount: 1 },
          },
        },
      ],
    });
  });

  it("discounts only the first friendly gear activated ability of the turn", () => {
    const game = stage({ p1: { base: [gearA.id, gearB.id] } });
    game.edit((draft) => void (draft.runePools.p1.energy = 5));
    const [first] = namedIn(game, "p1", "base", gearA.id);
    const [second] = namedIn(game, "p1", "base", gearB.id);

    activate(game, first!);
    expect(game.state.runePools.p1.energy).toBe(4);
    resolveAll(game);

    activate(game, first!);
    expect(game.state.runePools.p1.energy).toBe(2);
    resolveAll(game);

    activate(game, second!);
    expect(game.state.runePools.p1.energy).toBe(0);
    resolveAll(game);
  });

  it("does not discount a unit's activated ability", () => {
    const game = stage({ p1: { base: [gearA.id, unitWithAbility.id] } });
    game.edit((draft) => void (draft.runePools.p1.energy = 5));
    const [unit] = namedIn(game, "p1", "base", unitWithAbility.id);
    activate(game, unit!);
    expect(game.state.runePools.p1.energy).toBe(3);
    resolveAll(game);
  });

  it("resets each turn", () => {
    const game = stage({ p1: { base: [gearA.id, gearB.id] } });
    game.edit((draft) => void (draft.runePools.p1.energy = 10));
    const [first] = namedIn(game, "p1", "base", gearA.id);
    const [second] = namedIn(game, "p1", "base", gearB.id);
    activate(game, first!);
    resolveAll(game);
    expect(game.state.runePools.p1.energy).toBe(9);

    endTurn(game);
    endTurn(game);
    expect(game.state.turn.turnPlayer).toBe("p1");
    game.edit((draft) => void (draft.runePools.p1.energy = 5));
    activate(game, second!);
    expect(game.state.runePools.p1.energy).toBe(4);
    resolveAll(game);
  });

  it("does not discount when the battlefield is uncontrolled or controlled by the opponent", () => {
    for (const controller of [null, "p2"] as const) {
      const game = stage({ p1: { base: [gearA.id] } }, controller);
      game.edit((draft) => void (draft.runePools.p1.energy = 5));
      const [gearId] = namedIn(game, "p1", "base", gearA.id);
      activate(game, gearId!);
      expect(game.state.runePools.p1.energy).toBe(3);
      resolveAll(game);
    }
  });

  it("rejects the activation when the discounted cost cannot be paid", () => {
    const game = stage({ p1: { base: [gearA.id] } });
    game.edit((draft) => void (draft.runePools.p1.energy = 0));
    const [gearId] = namedIn(game, "p1", "base", gearA.id);
    expect(rejectionOf(() => activate(game, gearId!)).code).toBe("cannot_pay_cost");
  });
});
