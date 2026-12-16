import type { CardScript } from "../schema";

/**
 * "[Action]. As an additional cost to play this, exhaust a friendly unit.
 * [Stun] a unit."
 */
export const KI_BURST: CardScript = {
  name: "Ki Burst",
  abilities: [],
  keywords: [{ id: "action" }],
  additionalCosts: [
    {
      id: "exhaust",
      cost: { exhaust: { filter: { type: "unit", controller: "friendly" } } },
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "stun", target: { bound: "unit" } },
    ],
  },
};
