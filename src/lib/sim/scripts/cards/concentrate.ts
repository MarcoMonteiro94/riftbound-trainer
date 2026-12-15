import type { CardScript } from "../schema";

/**
 * "Draw 2. [Level 6][>] This costs [2] less. [Level 11][>] This costs [4]
 * less instead."
 */
export const CONCENTRATE: CardScript = {
  name: "Concentrate",
  abilities: [],
  keywords: [
    {
      id: "level",
      value: 6,
      ability: {
        id: "level6Cost",
        kind: "passive",
        condition: {
          kind: "not",
          condition: {
            kind: "xp",
            whose: "you",
            compare: { op: "gte", value: 11 },
          },
        },
        effects: [
          {
            affects: "self",
            op: { kind: "modifyCost", discount: { amount: 2 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
    {
      id: "level",
      value: 11,
      ability: {
        id: "level11Cost",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyCost", discount: { amount: 4 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
  effect: { kind: "draw", amount: 2 },
};
