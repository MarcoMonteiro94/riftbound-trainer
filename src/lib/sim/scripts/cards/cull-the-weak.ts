import type { CardScript } from "../schema";

/** "Each player kills one of their units." */
export const CULL_THE_WEAK: CardScript = {
  name: "Cull the Weak",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        when: "resolution",
        chooser: "each",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};
