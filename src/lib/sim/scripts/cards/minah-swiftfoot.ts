import type { CardScript } from "../schema";

/**
 * "When I move to a battlefield, choose one — Each player discards 1. / Each
 * player draws 1."
 */
export const MINAH_SWIFTFOOT: CardScript = {
  name: "Minah Swiftfoot",
  abilities: [
    {
      id: "onMoveToBattlefieldDiscardOrDraw",
      kind: "triggered",
      trigger: {
        event: "unitMoved",
        filter: { self: true },
        destination: { type: "battlefield" },
      },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "eachPlayer",
            step: { kind: "discard", who: "you", amount: 1 },
          },
          {
            kind: "eachPlayer",
            step: { kind: "draw", who: "you", amount: 1 },
          },
        ],
      },
    },
  ],
};
