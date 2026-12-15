import type { CardScript } from "../schema";

/** "When you play me, you may draw 1 or buff me." */
export const BUHRU_CAPTAIN: CardScript = {
  name: "Buhru Captain",
  abilities: [
    {
      id: "onPlayMayDrawOrBuff",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      optional: true,
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "draw", amount: 1 },
          { kind: "buff", target: "self" },
        ],
      },
    },
  ],
};
