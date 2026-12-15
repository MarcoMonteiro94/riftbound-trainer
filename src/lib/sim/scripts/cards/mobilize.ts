import type { CardScript } from "../schema";

/** "Channel 1 rune exhausted. If you can't, draw 1." */
export const MOBILIZE: CardScript = {
  name: "Mobilize",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "channel", amount: 1, exhausted: true, bind: "runes" },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "rune", in: { bound: "runes" } },
          compare: { op: "lt", value: 1 },
        },
        then: { kind: "draw", amount: 1 },
      },
    ],
  },
};
