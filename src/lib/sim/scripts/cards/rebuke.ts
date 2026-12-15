import type { CardScript } from "../schema";

/** "[Action]. Return a unit at a battlefield to its owner's hand." */
export const REBUKE: CardScript = {
  name: "Rebuke",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      { kind: "returnToHand", target: { bound: "target" } },
    ],
  },
};
