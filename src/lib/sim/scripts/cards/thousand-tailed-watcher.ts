import type { CardScript } from "../schema";

/** "[Accelerate]. When you play me, give enemy units -3 Might this turn, to a minimum of 1 Might." */
export const THOUSAND_TAILED_WATCHER: CardScript = {
  name: "Thousand-Tailed Watcher",
  abilities: [
    {
      id: "onPlayEnemyMightMin",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "giveMight",
        target: { type: "unit", controller: "enemy" },
        amount: -3,
        duration: "thisTurn",
        min: 1,
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
