import type { CardScript } from "../schema";

/**
 * "Deal 4 to a unit at a battlefield. If you control 7 or more runes, deal 7
 * to it instead. When it dies this turn, channel 1 rune exhausted."
 */
export const SIPHONING_STRIKE: CardScript = {
  name: "Siphoning Strike",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "if",
        condition: {
          kind: "count",
          filter: { type: "rune", controller: "friendly" },
          compare: { op: "gte", value: 7 },
        },
        then: { kind: "deal", target: { bound: "target" }, amount: 7 },
        else: { kind: "deal", target: { bound: "target" }, amount: 4 },
      },
      {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn", once: true },
          ability: {
            id: "whenItDiesChannel",
            kind: "triggered",
            trigger: { event: "unitKilled", filter: { in: { bound: "target" } } },
            effect: { kind: "channel", amount: 1, exhausted: true },
          },
        },
      },
    ],
  },
};
