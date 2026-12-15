import type { CardScript } from "../schema";

/** "[Action]. Each player kills one of their gear." */
export const ACCEPTABLE_LOSSES: CardScript = {
  name: "Acceptable Losses",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        when: "resolution",
        chooser: "each",
        filter: { type: "gear", controller: "friendly" },
        count: { exact: 1 },
        bind: "gear",
      },
      { kind: "kill", target: { bound: "gear" } },
    ],
  },
};
