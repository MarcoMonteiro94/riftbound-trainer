import type { CardScript } from "../schema";

/** "[Reaction]. Return a unit at a battlefield with 3 Might or less to its owner's hand." */
export const GUST: CardScript = {
  name: "Gust",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield", might: { op: "lte", value: 3 } },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "returnToHand", target: { bound: "target" } },
    ],
  },
};
