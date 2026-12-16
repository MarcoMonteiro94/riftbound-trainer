import type { CardScript } from "../schema";

/**
 * "When you conquer, if you assigned 3 or more excess damage, you may exhaust
 * me to ready a unit."
 */
export const VI_PILTOVER_ENFORCER: CardScript = {
  name: "Vi - Piltover Enforcer",
  abilities: [
    {
      id: "onConquerExcessMayReady",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        player: "you",
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      optional: true,
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          { kind: "ready", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
