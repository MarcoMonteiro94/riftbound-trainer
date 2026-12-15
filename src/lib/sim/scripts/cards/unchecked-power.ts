import type { CardScript } from "../schema";

/** "Exhaust all friendly units, then deal 12 to ALL units at battlefields." */
export const UNCHECKED_POWER: CardScript = {
  name: "Unchecked Power",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "exhaust", target: { type: "unit", controller: "friendly" } },
      { kind: "deal", target: { type: "unit", location: "battlefield" }, amount: 12 },
    ],
  },
};
