import type { CardScript } from "../schema";

/**
 * "[Deflect] (Opponents must pay [rainbow] to choose me with a spell or ability.)
 * When you play me, if an opponent's score is within 3 points of the Victory
 * Score, ready me and gain 3 XP."
 */
export const POPPY_PARAGON: CardScript = {
  name: "Poppy - Paragon",
  abilities: [
    {
      id: "onPlayReadyNearVictory",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "withinVictoryScore", whose: "opponent", distance: 3 },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "ready", target: "self" },
          { kind: "gainXp", amount: 3 },
        ],
      },
    },
  ],
  keywords: [{ id: "deflect" }],
};
