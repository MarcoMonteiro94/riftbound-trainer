import type { CardScript } from "../schema";

/**
 * "When I move, you may move an enemy unit here with less Might than me to a
 * different battlefield." The destination is a battlefield other than the
 * one the Move ended on (the event's `to` Location).
 */
export const IMPOSING_CHALLENGER: CardScript = {
  name: "Imposing Challenger",
  abilities: [
    {
      id: "onMoveMayMoveEnemy",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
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
                location: "here",
                mightBelowSource: true,
              },
              count: { exact: 1 },
              bind: "enemy",
            },
            {
              kind: "move",
              units: { bound: "enemy" },
              to: "chosen",
              filter: { type: "battlefield", notAtEventLocation: "to" },
            },
          ],
        },
      },
    },
  ],
};
