import type { CardScript } from "../schema";

/** "Ready up to 4 units, gear, and/or runes." */
export const ACCELERATION_GATE: CardScript = {
  name: "Acceleration Gate",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: ["unit", "gear", "rune"] },
        count: { upTo: 4 },
        bind: "objects",
      },
      { kind: "ready", target: { bound: "objects" } },
    ],
  },
};
