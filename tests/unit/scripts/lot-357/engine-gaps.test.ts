import { describe, expect, it } from "vitest";
import type { CardDefinition } from "@/lib/sim/engine";
import {
  EXECUTE_SCRIPT,
  execute,
  defsOf,
  makeGame,
  namedIn,
  placeAt,
  resolveAll,
} from "../lot-315/helpers";

const baseDef = {
  domains: [],
  energyCost: 0,
  powerCost: [],
  tags: [],
} as const;

const legend: CardDefinition = {
  ...baseDef,
  id: "test-legend",
  name: "Test Legend",
  type: "legend",
  abilities: [
    {
      id: "exhaustStep",
      kind: "activated",
      cost: {},
      effect: { kind: "exhaust", target: "self" },
    },
  ],
};

const drifter: CardDefinition = {
  ...baseDef,
  id: "test-drifter",
  name: "Test Drifter",
  type: "unit",
  might: 2,
  abilities: [
    {
      id: "onMovePoint",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};

const moveHome: CardDefinition = {
  ...baseDef,
  id: "test-move-home",
  name: "Test Move Home",
  type: "spell",
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "move", units: { bound: "unit" }, to: { baseOf: { bound: "unit" } } },
    ],
  },
};

const bomber: CardDefinition = {
  ...baseDef,
  id: "test-bomber",
  name: "Test Bomber",
  type: "unit",
  might: 1,
  keywords: [
    {
      id: "deathknell",
      ability: {
        id: "deathknellHere",
        kind: "triggered",
        trigger: { event: "unitKilled", filter: { self: true } },
        effect: { kind: "deal", target: { type: "unit", location: "here" }, amount: 4 },
      },
    },
  ],
};

const victim: CardDefinition = {
  ...baseDef,
  id: "test-victim",
  name: "Test Victim",
  type: "unit",
  might: 2,
};

const kill = execute();

describe("Engine DSL gaps (#357)", () => {
  it("exhaust step reaches a legend in the Legend Zone", () => {
    const game = makeGame({ p1: { legend: legend.id } }, defsOf(legend));
    const [legendId] = namedIn(game, "p1", "legendZone", legend.id);
    game.apply({
      type: "activateAbility",
      seat: "p1",
      sourceId: legendId!,
      abilityId: "exhaustStep",
    });
    resolveAll(game);
    expect(game.state.cards[legendId!]!.exhausted).toBe(true);
  });

  it("baseOf moves an enemy unit to its controller's Base as a Move, not a recall", () => {
    const game = makeGame(
      { p1: { hand: [moveHome.id] }, p2: { base: [drifter.id] } },
      defsOf(moveHome, drifter),
    );
    const [drifterId] = namedIn(game, "p2", "base", drifter.id);
    placeAt(game, 0, "p2", [drifterId!]);
    game.play(moveHome.id);
    if (game.state.pendingDecision !== null) game.decide([drifterId!]);
    resolveAll(game);
    expect(game.state.players.p2.base).toContain(drifterId!);
    expect(game.state.players.p1.base).not.toContain(drifterId!);
    expect(game.state.players.p2.points).toBe(1);
  });

  it("here falls back to the source's Location for a Deathknell after it left the board", () => {
    const game = makeGame(
      { p1: { base: [bomber.id, victim.id], hand: [kill.id] } },
      defsOf(bomber, victim, kill),
      [EXECUTE_SCRIPT],
    );
    const [bomberId] = namedIn(game, "p1", "base", bomber.id);
    const [victimId] = namedIn(game, "p1", "base", victim.id);
    placeAt(game, 0, "p1", [bomberId!, victimId!]);
    game.play(kill.id);
    game.decide([bomberId!]);
    resolveAll(game);
    expect(namedIn(game, "p1", "trash", bomber.id)).toHaveLength(1);
    expect(namedIn(game, "p1", "trash", victim.id)).toHaveLength(1);
  });
});
