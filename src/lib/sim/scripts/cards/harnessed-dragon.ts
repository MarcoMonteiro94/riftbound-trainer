import type { CardScript } from "../schema";

/** "When you play me, kill an enemy unit." */
export const HARNESSED_DRAGON: CardScript = {
  name: "Harnessed Dragon",
  abilities: [
    {
      id: "onPlayKillEnemy",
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
          { kind: "kill", target: { bound: "enemy" } },
        ],
      },
    },
  ],
};
