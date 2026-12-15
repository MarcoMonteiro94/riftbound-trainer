import type { CardScript } from "../schema";

/** "When I move, play a Gold gear token exhausted." */
export const TREASURE_HUNTER: CardScript = {
  name: "Treasure Hunter",
  abilities: [
    {
      id: "onMovePlayGold",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "playToken",
        token: "Gold",
        count: 1,
        location: "base",
        exhausted: true,
      },
    },
  ],
};
