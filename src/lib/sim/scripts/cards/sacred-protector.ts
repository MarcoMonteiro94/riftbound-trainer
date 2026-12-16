import type { CardScript } from "../schema";

/**
 * "I don't deal combat damage unless I'm at a battlefield with exactly one
 * other unit you control."
 */
export const SACRED_PROTECTOR: CardScript = {
  name: "Sacred Protector",
  abilities: [
    {
      id: "noCombatDamageUnlessOneOther",
      kind: "passive",
      condition: {
        kind: "not",
        condition: {
          kind: "all",
          conditions: [
            { kind: "source", filter: { location: "hereBattlefield" } },
            {
              kind: "countAtLocation",
              filter: { type: "unit", controller: "friendly", not: { self: true } },
              compare: { op: "eq", value: 1 },
            },
          ],
        },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "dealCombatDamage" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
