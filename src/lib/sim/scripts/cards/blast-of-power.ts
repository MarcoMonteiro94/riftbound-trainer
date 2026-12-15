import type { CardScript } from "../schema";

/** "[Action]. Kill a unit at a battlefield." */
export const BLAST_OF_POWER: CardScript = {
  name: "Blast of Power",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "kill", target: { bound: "unit" } },
    ],
  },
};
