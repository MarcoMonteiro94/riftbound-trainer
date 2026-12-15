import type { CardScript } from "../schema";

/**
 * "Channel 2 runes exhausted. If you couldn't channel 2 runes this way, draw 1."
 * The condition compares how many runes this Channel actually brought in.
 */
export const CATALYST_OF_AEONS: CardScript = {
  name: "Catalyst of Aeons",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "channel", amount: 2, exhausted: true, bind: "runes" },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "rune", in: { bound: "runes" } },
          compare: { op: "lt", value: 2 },
        },
        then: { kind: "draw", amount: 1 },
      },
    ],
  },
};
