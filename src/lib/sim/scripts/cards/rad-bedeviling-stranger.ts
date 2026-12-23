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
            filter: { type: "battlefield" },
            count: { exact: 1 },
            bind: "field",
          },
          {
            // Chosen with the battlefield, whether or not the condition will hold (355.12).
            kind: "choose",
            filter: { type: "unit", controller: "enemy", at: { bound: "field" } },
            count: { upTo: 1 },
            bind: "enemy",
          },
          {
            kind: "if",
            condition: {
              kind: "count",
              filter: { type: "unit", at: { bound: "field" } },
              compare: { op: "gte", value: 4 },
            },
            then: {
              kind: "if",
              condition: { kind: "bound", bound: "enemy" },
              then: {
                kind: "may",
                step: { kind: "returnToHand", target: { bound: "enemy" } },
              },
            },
          },
        ],
      },
    },
  ],
  keywords: [{ id: "hidden" }],
};
