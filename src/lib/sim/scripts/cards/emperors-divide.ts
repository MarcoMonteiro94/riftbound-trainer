import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Action]. Move any number of friendly units at a battlefield to
 * their base."
 */
export const EMPERORS_DIVIDE: CardScript = {
  name: "Emperor's Divide",
  abilities: [],
  keywords: [{ id: "hidden" }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly", location: "battlefield" },
        count: "anyNumber",
        bind: "units",
      },
      { kind: "move", units: { bound: "units" }, to: { baseOf: { bound: "units" } } },
    ],
  },
};
