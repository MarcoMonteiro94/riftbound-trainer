import { produce } from "immer";
import { describe, expect, it } from "vitest";
import {
  applyIntent,
  cardInstanceId,
  engineRules,
  objectsMatching,
  DEFAULT_RULES,
  type CardDefinitionMap,
  type GameState,
  type IntentInput,
  type Step,
} from "@/lib/sim/engine";
import { DEFS as BASE, makeState } from "./fixtures";

const c = cardInstanceId;
const step = (value: object) => value as Step;

const exhaustEnemies = step({ kind: "exhaust", target: { type: "unit", controller: "enemy" } });

function spell(id: string, effect: Step, energyCost = 0) {
  return {
    id,
    name: id,
    type: "spell" as const,
    domains: [],
    energyCost,
    powerCost: [],
    tags: [],
    timing: "reaction" as const,
    effect,
  };
}

const chooseAndCounter = (filter: object) =>
  step({
    kind: "sequence",
    steps: [
      { kind: "choose", filter, count: { exact: 1 }, bind: "item" },
      { kind: "counter", target: { bound: "item" } },
    ],
  });

const defs: CardDefinitionMap = {
  ...BASE,
  victim: spell("victim", exhaustEnemies, 5),
  probePaid: spell(
    "probePaid",
    chooseAndCounter({ type: "spell", paidCost: { op: "lte", value: 2 } }),
  ),
  probePaidLow: spell(
    "probePaidLow",
    chooseAndCounter({ type: "spell", paidCost: { op: "lte", value: 1 } }),
  ),
  probePaidPower: spell(
    "probePaidPower",
    chooseAndCounter({
      type: "spell",
      paidCost: { op: "lte", value: 2 },
      paidPowerCost: { op: "eq", value: 0 },
    }),
  ),
};

const rules = engineRules({
  finalization: {
    costHooks: [
      (state, item, cost) => {
        const defId = item.sourceId === undefined ? undefined : state.cards[item.sourceId]?.defId;
        if (defId === "victim") return { ...cost, energy: 2 };
        return { ...cost, energy: 0 };
      },
    ],
  },
});

function setup(reply: string): GameState {
  return produce(makeState(), (draft) => {
    draft.cards[c("c3")]!.defId = "victim";
    draft.cards[c("c7")]!.defId = reply;
    draft.runePools.p1.energy = 10;
    draft.runePools.p2.energy = 10;
  });
}

const act = (state: GameState, intent: IntentInput) => applyIntent(state, intent, defs, rules);

describe("chain filter: paid cost", () => {
  it("exposes the total cost paid (206 printed cost is 5, paid is 2)", () => {
    let s = act(setup("probePaid"), { type: "playCard", seat: "p1", cardId: c("c3") }).state;
    const item = s.chain.items[0]!;
    expect(item.paidCost).toEqual({ energy: 2, power: [] });
    expect(
      objectsMatching(
        s,
        { type: "spell", paidCost: { op: "lte", value: 2 }, paidPowerCost: { op: "eq", value: 0 } },
        { defs, rules, source: null, controller: "p2", bindings: {} },
      ),
    ).toEqual([item.sourceId!]);
    s = act(s, { type: "passPriority", seat: "p1" }).state;
    s = act(s, { type: "playCard", seat: "p2", cardId: c("c7") }).state;
    expect(s.chain.items).toHaveLength(2);
    s = act(s, { type: "passPriority", seat: "p2" }).state;
    s = act(s, { type: "passPriority", seat: "p1" }).state;
    expect(s.chain.items).toHaveLength(0);
    expect(s.players.p1.trash.some((id) => s.cards[id]?.defId === "victim")).toBe(true);
  });

  it("rejects a filter on paid cost that does not match", () => {
    let s = act(setup("probePaidLow"), { type: "playCard", seat: "p1", cardId: c("c3") }).state;
    s = act(s, { type: "passPriority", seat: "p1" }).state;
    expect(() => act(s, { type: "playCard", seat: "p2", cardId: c("c7") })).toThrow(
      /No legal choice/,
    );
  });

  it("rejects a filter on paid Power that does not match", () => {
    let s = act(setup("probePaidPower"), { type: "playCard", seat: "p1", cardId: c("c3") }).state;
    s = produce(s, (draft) => {
      delete draft.chain.items[0]!.paidCost;
      draft.chain.items[0]!.paidCost = { energy: 2, power: ["fury"] };
    });
    expect(
      objectsMatching(
        s,
        { type: "spell", paidPowerCost: { op: "eq", value: 0 } },
        {
          defs,
          rules: DEFAULT_RULES,
          source: null,
          controller: "p2",
          bindings: {},
        },
      ),
    ).toEqual([]);
  });
});
