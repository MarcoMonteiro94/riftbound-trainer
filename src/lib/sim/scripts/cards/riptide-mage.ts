import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When you play me, give an enemy unit -3 :rb_might: this turn."
 */
export const RIPTIDE_MAGE: CardScript = {
  name: "Riptide Mage",
  abilities: [
    {
      id: "onPlayGiveEnemyMinusThree",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "giveMight", target: { bound: "enemy" }, amount: -3, duration: "thisTurn" },
        ],
      },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
