import type { CardScript } from "../schema";

/**
 * "[Shield 3]. When you play me to a battlefield, you may move another unit
 * you control here to your base."
 */
export const STOIC_FERRYMAN: CardScript = {
  name: "Stoic Ferryman",
  abilities: [
    {
      id: "onPlayToBattlefieldMayMoveAllyBase",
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
                controller: "friendly",
                location: "here",
                not: { self: true },
              },
              count: { exact: 1 },
              bind: "unit",
            },
            { kind: "move", units: { bound: "unit" }, to: { baseOf: { bound: "unit" } } },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "shield", value: 3 }],
};
