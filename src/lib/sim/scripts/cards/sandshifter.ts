import type { CardScript } from "../schema";

/** "When you play me, kill an enemy unit with 3 Might or less." */
export const SANDSHIFTER: CardScript = {
  name: "Sandshifter",
  abilities: [
    {
      id: "onPlayKillSmallEnemy",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "enemy",
              might: { op: "lte", value: 3 },
            },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "kill", target: { bound: "enemy" } },
        ],
      },
    },
  ],
};
