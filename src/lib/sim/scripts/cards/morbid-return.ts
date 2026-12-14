import type { CardScript } from "../schema";

/** "[Action]. Return a unit from your trash to your hand." */
export const MORBID_RETURN: CardScript = {
  name: "Morbid Return",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", zone: "trash", controller: "friendly" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "returnToHand", target: { bound: "target" } },
    ],
  },
};
