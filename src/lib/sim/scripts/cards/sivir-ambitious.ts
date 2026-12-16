import type { CardScript } from "../schema";

/**
 * "[Deflect 2]. When I conquer after an attack, if you assigned 5 or more
 * excess damage to enemy units, you may deal that much to an enemy unit."
 */
export const SIVIR_AMBITIOUS: CardScript = {
  name: "Sivir - Ambitious",
  abilities: [
    {
      id: "onAttackConquerExcessDeal",
      kind: "triggered",
      optional: true,
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "all",
          conditions: [
            { kind: "attacker" },
            { kind: "excessDamageAssigned", whose: "you", compare: { op: "gte", value: 5 } },
          ],
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "deal", target: { bound: "unit" }, amount: { excessDamage: true } },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect", value: 2 }],
};
