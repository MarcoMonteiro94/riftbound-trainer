import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  getMight,
  legalIntents,
  type CardDefinition,
  type CardInstanceId,
} from "@/lib/sim/engine";
import { buildScriptMap } from "@/lib/sim/scripts";
import { scenario } from "../scripts/harness";

/*
 * Engine gaps of #358, exercised with synthetic definitions and real intents.
 */

const providers = DEFAULT_RULES.effectProviders;

const freeUnit = (
  id: string,
  abilities: CardDefinition["abilities"] = [],
  extra: Partial<CardDefinition> = {},
): CardDefinition => ({
  id,
  name: id,
  type: "unit",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  might: 2,
  tags: [],
  abilities,
  ...extra,
});

const buffedPassive = freeUnit("buffedPassive", [
  {
    id: "whileBuffed",
    kind: "passive",
    condition: { kind: "sourceBuffed" },
    effects: [
      {
        affects: "self",
        op: { kind: "modifyMight", amount: 2 },
        duration: "whileSourceOnBoard",
      },
    ],
  },
  {
    id: "spendBuff",
    kind: "activated",
    cost: { spendBuff: { filter: { type: "unit", self: true, controller: "friendly" } } },
    effect: { kind: "exhaust", target: "self" },
  },
]);

const arenaBar: CardDefinition = {
  id: "arenaBar",
  name: "Arena Bar",
  type: "gear",
  domains: ["body"],
  energyCost: 0,
  powerCost: [],
  tags: [],
  abilities: [
    {
      id: "buffExhausted",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", exhausted: true },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};

const watcherAdded = freeUnit("watcherAdded", [
  {
    id: "onBuffAdded",
    kind: "triggered",
    trigger: {
      event: "countersChanged",
      counter: "buff",
      counterChange: "added",
      player: "you",
      filter: { type: "unit", controller: "friendly" },
    },
    effect: { kind: "draw", amount: 1 },
  },
]);

const watcherRemoved = freeUnit("watcherRemoved", [
  {
    id: "onBuffRemoved",
    kind: "triggered",
    trigger: {
      event: "countersChanged",
      counter: "buff",
      counterChange: "removed",
      player: "you",
      filter: { type: "unit", controller: "friendly" },
    },
    effect: { kind: "draw", amount: 1 },
  },
]);

const sergeant = freeUnit("sergeant", [], { might: 4 });
const gust: CardDefinition = {
  id: "gust",
  name: "gust",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: { kind: "draw", amount: 0 },
};
const execute: CardDefinition = {
  id: "execute",
  name: "execute",
  type: "spell",
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};

const defs = Object.fromEntries(
  [buffedPassive, arenaBar, watcherAdded, watcherRemoved, sergeant, gust, execute].map((def) => [
    def.id,
    def,
  ]),
);

const scripts = [
  {
    name: "Arena Bar",
    abilities: arenaBar.abilities,
  },
];

const named = (
  game: ReturnType<typeof scenario>,
  seat: "p1" | "p2",
  zone: "base" | "hand" | "trash",
  defId: string,
) => game.state.players[seat][zone].filter((id) => game.state.cards[id]!.defId === defId);

describe("#358: sourceBuffed condition and spending the source's buff", () => {
  it("turns the condition on with a buff and off after spending it", () => {
    const game = scenario(
      {
        p1: { base: [buffedPassive.id, arenaBar.id] },
        p2: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const unit = named(game, "p1", "base", buffedPassive.id)[0]!;
    const bar = named(game, "p1", "base", arenaBar.id)[0]!;
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = true;
    });
    expect(getMight(game.state, game.defs, unit, providers)).toBe(2);
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === "spendBuff",
      ),
    ).toBe(false);

    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: bar,
      abilityId: "buffExhausted",
    });
    game.passBoth();
    expect(getMight(game.state, game.defs, unit, providers)).toBe(5);
    expect(
      legalIntents(game.state, "p1", game.defs).some(
        (intent) => intent.type === "activateAbility" && intent.abilityId === "spendBuff",
      ),
    ).toBe(true);

    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit,
      abilityId: "spendBuff",
    });
    game.passBoth();
    expect(game.state.cards[unit]!.counters).toBeUndefined();
    expect(getMight(game.state, game.defs, unit, providers)).toBe(2);
  });
});

describe("#358: countersChanged trigger filters counter type and direction", () => {
  it("only the added watcher fires when a buff is placed, only the removed one when it is spent", () => {
    const game = scenario(
      {
        p1: {
          base: [buffedPassive.id, watcherAdded.id, watcherRemoved.id, arenaBar.id],
          mainDeck: Array<string>(4).fill(gust.id),
        },
      },
      defs,
      scripts,
    );
    const unit = named(game, "p1", "base", buffedPassive.id)[0]!;
    const bar = named(game, "p1", "base", arenaBar.id)[0]!;
    game.edit((draft) => {
      draft.cards[unit]!.exhausted = true;
    });
    const handBefore = game.state.players.p1.hand.length;

    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: bar,
      abilityId: "buffExhausted",
    });
    game.passBoth();
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.players.p1.hand).toHaveLength(handBefore + 1);

    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: unit,
      abilityId: "spendBuff",
    });
    game.passBoth();
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.players.p1.hand).toHaveLength(handBefore + 2);
  });
});

describe("#358: unit deaths of the turn", () => {
  it("records a unit death and empties the record when the next turn starts", () => {
    const game = scenario(
      {
        p1: { hand: [execute.id], mainDeck: Array<string>(4).fill(gust.id) },
        p2: { base: [sergeant.id], mainDeck: Array<string>(4).fill(gust.id) },
      },
      defs,
      scripts,
    );
    game.play(execute.id);
    while (game.state.chain.items.length > 0) game.passBoth();
    expect(game.state.unitDeathsThisTurn).toEqual({ p1: 0, p2: 1 });

    game.apply({ type: "endTurn", seat: "p1" });
    game.apply({ type: "endTurn", seat: "p2" });
    expect(game.state.turn.turnPlayer).toBe("p1");
    expect(game.state.unitDeathsThisTurn).toEqual({ p1: 0, p2: 0 });
  });
});

describe("#358: trigger subject binding is part of the script grammar", () => {
  it("accepts a trigger effect that reads the event subject as it", () => {
    const script = {
      name: "Subject Test",
      abilities: [
        {
          id: "onReady",
          kind: "triggered",
          trigger: {
            event: "readied",
            player: "you",
            filter: { type: "unit", controller: "friendly" },
          },
          effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
        },
      ],
    };
    expect(Object.hasOwn(buildScriptMap([script]), "Subject Test")).toBe(true);
  });
});

describe("#358: unitMoved events carry the mover", () => {
  it("emits by when a Standard Move happens and exposes the destination to triggers", () => {
    const game = scenario(
      {
        p1: { base: [sergeant.id] },
      },
      defs,
      scripts,
    );
    const unit = named(game, "p1", "base", sergeant.id)[0]!;
    const { events } = game.apply({
      type: "standardMove",
      seat: "p1",
      unitIds: [unit],
      destination: { kind: "battlefield", id: game.state.battlefields[0]!.card },
    });
    const moved = events.find(
      (event): event is Extract<typeof event, { kind: "unitMoved" }> => event.kind === "unitMoved",
    )!;
    expect(moved).toMatchObject({
      unit,
      from: { kind: "base", seat: "p1" },
      to: { kind: "battlefield", id: game.state.battlefields[0]!.card },
      by: "p1",
    });
    const _check: CardInstanceId = moved.unit;
    expect(_check).toBe(unit);
  });
});
