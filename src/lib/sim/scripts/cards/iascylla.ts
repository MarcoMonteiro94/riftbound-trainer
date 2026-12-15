import type { CardScript } from "../schema";

/**
 * "When I hold, at the start of your next Main Phase, you may move an enemy
 * unit to this battlefield." The Hold creates a Delayed Trigger for this turn
 * that fires in the controller's Main Phase; "here" is Iascylla's
 * battlefield.
 */
export const IASCILLA: CardScript = {
  name: "Iascylla",
  abilities: [
    {
      id: "onHoldMoveEnemyAtMain",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "createDelayed",
        delayed: {
          window: { duration: "thisTurn" },
          ability: {
            id: "moveEnemyAtMain",
            kind: "triggered",
            trigger: { event: "phaseStarted", phase: "main", player: "you" },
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
        },
      },
    },
  ],
};
