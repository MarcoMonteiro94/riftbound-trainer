import type { CardScript } from "../schema";

/** "When you stun one or more enemy units, buff a friendly unit." */
export const LEONA_RADIANT_DAWN: CardScript = {
  name: "Leona - Radiant Dawn",
  abilities: [
    {
      id: "onStunEnemyBuffFriendly",
      kind: "triggered",
      trigger: {
        event: "stunned",
        player: "you",
        filter: { type: "unit", controller: "enemy" },
      },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
