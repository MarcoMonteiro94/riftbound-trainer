import type { CardScript } from "../schema";

/**
 * "Starting with the next player, each player may return a unit to its
 * owner's hand." The "up to 1" choice is the optional "may": choosing no unit
 * declines.
 */
export const WHIRLWIND: CardScript = {
  name: "Whirlwind",
  abilities: [],
  effect: {
    kind: "eachPlayer",
    order: "opponent",
    step: {
      kind: "sequence",
      steps: [
        {
          kind: "choose",
          when: "resolution",
          filter: { type: "unit" },
          count: { upTo: 1 },
          bind: "unit",
        },
        { kind: "returnToHand", target: { bound: "unit" } },
      ],
    },
  },
};
