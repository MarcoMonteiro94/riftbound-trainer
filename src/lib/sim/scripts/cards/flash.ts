import type { CardScript } from "../schema";

/** "[Reaction]. Move up to 2 friendly units to base." */
export const FLASH: CardScript = {
  name: "Flash",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { upTo: 2 },
        bind: "units",
      },
      { kind: "move", units: { bound: "units" }, to: "base" },
    ],
  },
};
