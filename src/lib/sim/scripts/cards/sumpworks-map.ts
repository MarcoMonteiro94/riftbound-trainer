import type { CardScript } from "../schema";

/**
 * "[Reaction]. [Temporary]. When an opponent scores, draw 1."
 */
export const SUMPWORKS_MAP: CardScript = {
  name: "Sumpworks Map",
  abilities: [
    {
      id: "onOpponentScoresDraw",
      kind: "triggered",
      trigger: { event: "scored", player: "opponent" },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  keywords: [{ id: "temporary" }],
};
