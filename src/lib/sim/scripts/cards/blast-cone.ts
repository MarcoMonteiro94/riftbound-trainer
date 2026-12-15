import type { CardScript } from "../schema";

/**
 * "When you play this, you may move an enemy unit. When you move an enemy unit,
 * you may exhaust this to [Stun] it."
 */
export const BLAST_CONE: CardScript = {
  name: "Blast Cone",
  abilities: [
    {
      id: "onPlayMayMoveEnemy",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: "unit", controller: "enemy" },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "move", units: { bound: "enemy" }, to: "chosen" },
          ],
        },
      },
    },
    {
      id: "onMoveEnemyMayStun",
      kind: "triggered",
      optional: true,
      cost: { exhaustSelf: true },
      trigger: {
        event: "unitMoved",
        player: "you",
        filter: { type: "unit", controller: "enemy" },
      },
      effect: { kind: "stun", target: { bound: "it" } },
    },
  ],
};
