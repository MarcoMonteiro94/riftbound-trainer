import type { CardScript } from "../schema";

/**
 * "[Hidden]. [Backline]. Once each turn, when an enemy unit dies while I'm at a
 * battlefield, play a Gold gear token exhausted."
 */
export const PYKE_RETURNED: CardScript = {
  name: "Pyke - Returned",
  abilities: [
    {
      id: "oncePerTurnEnemyDiesPlayGold",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", controller: "enemy" },
        condition: { kind: "source", filter: { location: "battlefield" } },
      },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
  keywords: [{ id: "hidden" }, { id: "backline" }],
};
