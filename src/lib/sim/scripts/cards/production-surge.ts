import type { CardScript } from "../schema";

/**
 * "This costs [2] less if you control a Mech. Play a 3 Might Mech unit token
 * to your base. Draw 1."
 */
export const PRODUCTION_SURGE: CardScript = {
  name: "Production Surge",
  abilities: [
    {
      id: "costLessWithMech",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { zone: "board", controller: "friendly", tags: ["Mech"] },
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "playToken", token: "Mech", count: 1, location: "base" },
      { kind: "draw", amount: 1 },
    ],
  },
};
