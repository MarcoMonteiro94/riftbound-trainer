import type { CardScript } from "../schema";

/** "[Reaction]. Counter a spell that costs no more than [4] and no more than [A]." */
export const DEFY: CardScript = {
  name: "Defy",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: "spell",
          cost: { op: "lte", value: 4 },
          powerCost: { op: "lte", value: 1 },
        },
        count: { exact: 1 },
        bind: "spell",
      },
      { kind: "counter", target: { bound: "spell" } },
    ],
  },
};
