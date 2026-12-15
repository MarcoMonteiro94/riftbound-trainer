import type { CardScript } from "../schema";

/** "Move an enemy unit." The controller chooses its destination (Base or battlefield) as it resolves. */
export const CHARM: CardScript = {
  name: "Charm",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "move", units: { bound: "enemy" }, to: "chosen" },
    ],
  },
};
