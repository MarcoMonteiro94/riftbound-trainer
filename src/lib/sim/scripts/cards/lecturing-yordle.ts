import type { CardScript } from "../schema";

/** "[Tank]. When you play me, draw 1." */
export const LECTURING_YORDLE: CardScript = {
  name: "Lecturing Yordle",
  abilities: [
    {
      id: "onPlayDraw",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "tank" }],
};
