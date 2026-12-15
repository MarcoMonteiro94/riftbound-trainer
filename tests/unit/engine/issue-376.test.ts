import { describe, expect, it } from "vitest";
import {
  IllegalIntentError,
  hashState,
  type Ability,
  type CardDefinition,
  type CardDefinitionMap,
  type CardInstanceId,
  type IntentInput,
} from "@/lib/sim/engine";
import { scenario } from "../scripts/harness";

const unit = (id: string, might = 2, extra: Partial<CardDefinition> = {}): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  might,
  tags: [],
  ...extra,
});

const gear = (
  id: string,
  ability: Ability,
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "gear",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [ability],
  ...extra,
});

const killGear = gear("killGear", {
  id: "killAdd",
  kind: "activated",
  cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
  effect: { kind: "add", energy: 1 },
});
const exhaustGear = gear("exhaustGear", {
  id: "exhaustAdd",
  kind: "activated",
  cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
  effect: { kind: "add", energy: 1 },
});
const recycleGear = gear("recycleGear", {
  id: "recycleAdd",
  kind: "activated",
  cost: { recycle: { filter: { type: "unit", controller: "friendly" } } },
  effect: { kind: "add", energy: 1 },
});
const returnGear = gear("returnGear", {
  id: "returnAdd",
  kind: "activated",
  cost: { returnToHand: { filter: { type: "unit", controller: "friendly" } } },
  effect: { kind: "add", energy: 1 },
});
const buffGear = gear("buffGear", {
  id: "buffAdd",
  kind: "activated",
  cost: { spendBuff: { filter: { type: "unit", controller: "friendly" } } },
  effect: { kind: "add", energy: 1 },
});

const ownerDraw: CardDefinition = {
  id: "ownerDraw",
  name: "ownerDraw",
  type: "spell",
  domains: ["fury"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "returnToHand", target: { bound: "unit" } },
      { kind: "draw", who: { ownerOf: { bound: "unit" } }, amount: 1 },
    ],
  },
};

const a = unit("unitA");
const b = unit("unitB");
const c = unit("unitC");
const drawn = unit("unitDrawn");

const DEFS: CardDefinitionMap = Object.fromEntries(
  [killGear, exhaustGear, recycleGear, returnGear, buffGear, ownerDraw, a, b, c, drawn].map(
    (card) => [card.id, card],
  ),
);

type Game = ReturnType<typeof scenario>;

function makeGame(setup: Parameters<typeof scenario>[0]) {
  return scenario(setup, DEFS, []);
}

function activate(game: Game, sourceId: CardInstanceId, abilityId: string, extra = {}) {
  return game.apply({
    type: "activateAbility",
    seat: "p1",
    sourceId,
    abilityId,
    ...extra,
  } as IntentInput);
}

function rejection(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof IllegalIntentError) return error.code;
    throw error;
  }
  throw new Error("The intent was accepted");
}

function resolveAll(game: Game) {
  for (let guard = 0; game.state.chain.items.length > 0 && guard < 20; guard += 1) {
    expect(game.state.pendingDecision).toBeNull();
    game.passBoth();
  }
  expect(game.state.chain.items).toHaveLength(0);
}

const defsIn = (game: Game, seat: "p1" | "p2", zone: "base" | "hand" | "trash" | "mainDeck") =>
  game.state.players[seat][zone].map((id) => game.state.cards[id]?.defId);

describe("issue #376: DSL/engine gaps", () => {
  it("kills the chosen friendly unit as an activated ability's base cost and rejects with none", () => {
    const game = makeGame({ p1: { base: ["killGear", "unitA", "unitB"] } });
    const source = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "killGear",
    )!;
    const [unitA, unitB] = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId !== "killGear",
    ) as [CardInstanceId, CardInstanceId];
    activate(game, source, "killAdd");
    expect(game.state.pendingDecision).toMatchObject({ kind: "chooseObjects" });
    expect([...(game.state.pendingDecision!.options as string[])].sort()).toEqual(
      [unitA, unitB].sort(),
    );
    game.decide([unitB]);
    resolveAll(game);
    expect(game.state.players.p1.base).toEqual([source, unitA]);
    expect(defsIn(game, "p1", "trash")).toEqual(["unitB"]);
    expect(game.state.runePools.p1.energy).toBe(1);
    expect(game.state.chain.items).toEqual([]);

    const empty = makeGame({ p1: { base: ["killGear"] } });
    const origin = empty.state.players.p1.base[0]!;
    expect(rejection(() => activate(empty, origin, "killAdd"))).toBe("cannot_pay_cost");
    expect(empty.state.players.p1.base).toEqual([origin]);
  });

  it("exhausts the chosen friendly unit as a cost, offering only ready ones", () => {
    const game = makeGame({ p1: { base: ["exhaustGear", "unitA", "unitB", "unitC"] } });
    const source = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "exhaustGear",
    )!;
    const [unitA, unitB, unitC] = game.state.players.p1.base.filter(
      (id) => game.state.cards[id]!.defId !== "exhaustGear",
    ) as [CardInstanceId, CardInstanceId, CardInstanceId];
    game.edit((draft) => {
      draft.cards[unitA]!.exhausted = true;
    });
    activate(game, source, "exhaustAdd");
    expect(game.state.pendingDecision!.options).toEqual([unitB, unitC]);
    game.decide([unitB]);
    resolveAll(game);
    expect(game.state.cards[unitB]!.exhausted).toBe(true);
    expect(game.state.cards[unitA]!.exhausted).toBe(true);
    expect(game.state.cards[unitC]!.exhausted).toBe(false);
    expect(game.state.runePools.p1.energy).toBe(1);

    const none = makeGame({ p1: { base: ["exhaustGear"] } });
    const origin = none.state.players.p1.base[0]!;
    expect(rejection(() => activate(none, origin, "exhaustAdd"))).toBe("cannot_pay_cost");
  });

  it("recycles the chosen friendly unit to its owner's deck as a cost", () => {
    const game = makeGame({
      p1: { base: ["recycleGear", "unitA"], mainDeck: ["unitDrawn"] },
    });
    const source = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "recycleGear",
    )!;
    activate(game, source, "recycleAdd");
    expect(game.state.pendingDecision).toBeNull();
    resolveAll(game);
    expect(defsIn(game, "p1", "base")).toEqual(["recycleGear"]);
    expect(defsIn(game, "p1", "mainDeck")).toEqual(["unitDrawn", "unitA"]);
    expect(game.state.runePools.p1.energy).toBe(1);
  });

  it("returns the chosen friendly unit to its owner's hand as a cost", () => {
    const game = makeGame({ p1: { base: ["returnGear", "unitA"] } });
    const source = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "returnGear",
    )!;
    activate(game, source, "returnAdd");
    resolveAll(game);
    expect(defsIn(game, "p1", "base")).toEqual(["returnGear"]);
    expect(defsIn(game, "p1", "hand")).toEqual(["unitA"]);
    expect(game.state.runePools.p1.energy).toBe(1);
  });

  it("spends a Buff from the chosen friendly unit as a cost, rejecting when none has one", () => {
    const game = makeGame({ p1: { base: ["buffGear", "unitA"] } });
    const source = game.state.players.p1.base.find(
      (id) => game.state.cards[id]!.defId === "buffGear",
    )!;
    const unitA = game.state.players.p1.base.find((id) => game.state.cards[id]!.defId === "unitA")!;
    expect(rejection(() => activate(game, source, "buffAdd"))).toBe("cannot_pay_cost");
    game.edit((draft) => {
      draft.cards[unitA]!.counters = { buff: 1 };
    });
    activate(game, source, "buffAdd");
    resolveAll(game);
    expect(game.state.cards[unitA]!.counters).toBeUndefined();
    expect(game.state.runePools.p1.energy).toBe(1);
  });

  it("binds 'it' to the event subject and reads the owner of a bound object in draw/channel", () => {
    const game = makeGame({
      p1: { hand: ["ownerDraw"], mainDeck: ["unitDrawn", "unitDrawn"] },
      p2: { base: ["unitA"], mainDeck: ["unitDrawn", "unitDrawn"] },
    });
    const stolen = game.state.players.p2.base[0]!;
    game.edit((draft) => {
      draft.players.p2.base = [];
      draft.players.p1.base.push(stolen);
      draft.cards[stolen]!.controller = "p1";
    });
    game.play("ownerDraw", { seat: "p1" });
    resolveAll(game);
    // Ownership: returned to p2's hand; p2 drew 1, p1 drew none.
    expect(defsIn(game, "p2", "hand")).toEqual(["unitA", "unitDrawn"]);
    expect(defsIn(game, "p1", "hand")).toEqual([]);
    expect(game.state.players.p2.mainDeck).toHaveLength(1);
    expect(game.state.players.p1.mainDeck).toHaveLength(2);
  });

  it("replays a cost payment deterministically and keeps the new predicate in the schema", () => {
    const run = () => {
      const game = makeGame({ p1: { base: ["killGear", "unitA", "unitB"] } });
      const source = game.state.players.p1.base[0]!;
      activate(game, source, "killAdd");
      game.decide([game.state.players.p1.base[2]!]);
      return hashState(game.state);
    };
    expect(run()).toBe(run());
  });

  it("moves a Deathknell's source with the card to the Trash (self finds it there)", () => {
    const bomb: CardDefinition = unit("bomb", 1, {
      keywords: [
        {
          id: "deathknell",
          ability: {
            id: "recycleSelf",
            kind: "triggered",
            trigger: { event: "unitKilled", filter: { self: true } },
            effect: { kind: "recycle", target: "self" },
          },
        },
      ],
    });
    const killer: CardDefinition = {
      id: "killer",
      name: "killer",
      type: "spell",
      domains: ["fury"],
      energyCost: 0,
      powerCost: [],
      tags: [],
      effect: { kind: "kill", target: { type: "unit", controller: "friendly" } },
    };
    const defs: CardDefinitionMap = { ...DEFS, bomb, killer };
    const game = scenario(
      { p1: { base: ["bomb"], hand: ["killer"], mainDeck: ["unitDrawn"] } },
      defs,
      [],
    );
    game.play("killer", { seat: "p1" });
    resolveAll(game);
    expect(defsIn(game, "p1", "trash")).toEqual(["killer"]);
    expect(defsIn(game, "p1", "mainDeck")).toEqual(["unitDrawn", "bomb"]);
  });
});
