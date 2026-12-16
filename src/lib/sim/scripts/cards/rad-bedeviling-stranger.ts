import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me, choose a battlefield. If there are 4 or more
 * units there, you may return an enemy unit there to its owner's hand."
 */
export const BEDEVILING_STRANGER: CardScript = {
  name: "Bedeviling Stranger",
  abilities: [
    {
      id: "onPlayChooseFieldReturnEnemy",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "battlefield" },
            count: { exact: 1 },
            bind: "field",
          },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "unit", at: { bound: "field" } },
              compare: { op: "gte", value: 4 },
            },
            then: {
              kind: "may",
              step: {
                kind: "sequence",
                steps: [
                  {
                    kind: "choose",
                    when: "resolution",
                    filter: { type: "unit", controller: "enemy", at: { bound: "field" } },
                    count: { exact: 1 },
                    bind: "enemy",
                  },
                  { kind: "returnToHand", target: { bound: "enemy" } },
                ],
              },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
