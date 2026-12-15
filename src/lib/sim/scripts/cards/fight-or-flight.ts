import type { CardScript } from "../schema";

/** "[Hidden]. [Action]. Move a unit from a battlefield to its base." */
export const FIGHT_OR_FLIGHT: CardScript = {
  name: "Fight or Flight",
  keywords: [{ id: "hidden" }],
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
      { kind: "move", units: { bound: "unit" }, to: { baseOf: { bound: "unit" } } },
    ],
  },
};
