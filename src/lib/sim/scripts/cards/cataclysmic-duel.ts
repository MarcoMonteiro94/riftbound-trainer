import type { CardScript } from "../schema";

/** "Each player chooses a unit they control. Kill the rest." */
export const CATACLYSMIC_DUEL: CardScript = {
  name: "Cataclysmic Duel",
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
        bind: "kept",
      },
      { kind: "kill", target: { type: "unit", not: { in: { bound: "kept" } } } },
    ],
  },
};
