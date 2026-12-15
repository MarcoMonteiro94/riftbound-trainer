import type { CardScript } from "../schema";

/**
 * "You may spend 5 XP as an additional cost to play this. Choose an enemy unit at a battlefield
 * with 3 Might or less. If you paid the additional cost, choose any enemy unit at a battlefield
 * instead. Take control of it, exhaust it, and recall it."
 */
export const CONSCRIPTION: CardScript = {
  name: "Conscription",
  abilities: [],
  additionalCosts: [{ id: "xp", optional: true, cost: { spendXp: 5 } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        condition: { kind: "not", condition: { kind: "paidAdditional", id: "xp" } },
        filter: {
          type: "unit",
          controller: "enemy",
          location: "battlefield",
          might: { op: "lte", value: 3 },
        },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "choose",
        condition: { kind: "paidAdditional", id: "xp" },
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "gainControl", target: { bound: "target" } },
      { kind: "exhaust", target: { bound: "target" } },
      { kind: "recall", target: { bound: "target" } },
    ],
  },
};
