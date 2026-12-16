import type { CardScript } from "../schema";

/**
 * "When you play a unit with Might greater than each other unit on the board,
 * exhaust me to draw 1."
 */
export const TITANIC_SHRINE: CardScript = {
  name: "Titanic Shrine",
  abilities: [
    {
      id: "onPlayBiggestUnitExhaustDraw",
      kind: "triggered",
      cost: { exhaustSelf: true },
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "unit" },
        condition: {
          kind: "count",
          filter: {
            type: "unit",
            not: { in: { bound: "it" } },
            mightVsBound: { op: "gte", bound: { bound: "it" } },
          },
          compare: { op: "eq", value: 0 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
