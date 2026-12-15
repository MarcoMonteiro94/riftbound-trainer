import type { CardScript } from "../schema";

/**
 * "[Ganking]. The third time I move in a turn, you score 1 point."
 * The per-turn Move count lives on the unit (`movesThisTurn`), not on a
 * generic ability use, and starts over when a turn begins.
 */
export const YASUO_WINDRIDER: CardScript = {
  name: "Yasuo - Windrider",
  keywords: [{ id: "ganking" }],
  abilities: [
    {
      id: "thirdMoveScore",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        condition: {
          kind: "movedTimesThisTurn",
          compare: { op: "eq", value: 3 },
        },
      },
      effect: { kind: "gainPoint", amount: 1 },
    },
  ],
};
