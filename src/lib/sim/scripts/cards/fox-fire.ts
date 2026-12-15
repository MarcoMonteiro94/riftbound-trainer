import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Kill any number of units at a battlefield with total
 * Might 4 or less."
 */
export const FOX_FIRE: CardScript = {
  name: "Fox-Fire",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: "anyNumber",
        bind: "units",
        maxTotalMight: 4,
      },
      { kind: "kill", target: { bound: "units" } },
    ],
  },
};
