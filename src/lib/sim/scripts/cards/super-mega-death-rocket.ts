import type { CardScript } from "../schema";

/**
 * "Deal 5 to a unit. When you conquer, you may discard 1 to return this from your trash to your
 * hand."
 */
export const SUPER_MEGA_DEATH_ROCKET: CardScript = {
  name: "Super Mega Death Rocket!",
  abilities: [
    {
      id: "conquerReturn",
      kind: "triggered",
      zone: "trash",
      trigger: { event: "scored", method: "conquer", player: "you" },
      effect: {
        kind: "if",
        condition: {
          kind: "all",
          conditions: [
            { kind: "source", filter: { zone: "trash" } },
            { kind: "handSize", whose: "you", compare: { op: "gte", value: 1 } },
          ],
        },
        then: {
          kind: "may",
          step: {
            kind: "sequence",
            steps: [
              { kind: "discard", amount: 1 },
              { kind: "returnToHand", target: "self" },
            ],
          },
        },
      },
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      { kind: "deal", target: { bound: "target" }, amount: 5 },
    ],
  },
};
