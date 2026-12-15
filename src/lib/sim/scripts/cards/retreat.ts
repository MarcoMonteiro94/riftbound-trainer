import type { CardScript } from "../schema";

/**
 * "[Reaction]. Return a friendly unit to its owner's hand. Its owner channels
 * 1 rune exhausted."
 */
export const RETREAT: CardScript = {
  name: "Retreat",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      { kind: "returnToHand", target: { bound: "unit" } },
      {
        kind: "channel",
        amount: 1,
        exhausted: true,
        player: { ownerOf: { bound: "unit" } },
      },
    ],
  },
};
