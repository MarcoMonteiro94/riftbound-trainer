import type { CardScript } from "../schema";

/**
 * "[Reaction]. Counter an enemy spell or ability that chooses a friendly unit
 * or gear."
 */
export const NOT_SO_FAST: CardScript = {
  name: "Not So Fast",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: {
          type: ["spell", "ability"],
          controller: "enemy",
          chosen: { type: ["unit", "gear"], controller: "friendly" },
        },
        count: { exact: 1 },
        bind: "item",
      },
      { kind: "counter", target: { bound: "item" } },
    ],
  },
};
