import type { CardScript } from "../schema";

/**
 * "[Tank]. When you play me to a battlefield, you may move an enemy unit to
 * here. When I hold, return me to my owner's hand."
 */
export const BLITZCRANK_IMPASSIVE: CardScript = {
  name: "Blitzcrank - Impassive",
  abilities: [
    {
      id: "onPlayToBattlefieldMoveEnemyHere",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        playedTo: "battlefield",
      },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: {
                type: "unit",
                controller: "enemy",
                not: { location: "here" },
              },
              count: { exact: 1 },
              bind: "enemy",
            },
            { kind: "move", units: { bound: "enemy" }, to: "here" },
          ],
        },
      },
    },
    {
      id: "onHoldReturnToHand",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "returnToHand", target: "self" },
    },
  ],
  keywords: [{ id: "tank" }],
};
