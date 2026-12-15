import type { CardScript } from "../schema";

/** "Return up to 2 units from trashes to their owners' hands." */
export const SHADOWS_OF_THE_PAST: CardScript = {
  name: "Shadows of the Past",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", zone: "trash" },
        count: { upTo: 2 },
        bind: "units",
      },
      { kind: "returnToHand", target: { bound: "units" } },
    ],
  },
};
