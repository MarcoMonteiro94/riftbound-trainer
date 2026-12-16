import type { CardScript } from "../schema";

/**
 * "When I hold, play three Bomb gear tokens to a single battlefield."
 */
export const EXPLOSIMIAN: CardScript = {
  name: "Explosimian",
  abilities: [
    {
      id: "onHoldPlayBombs",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            when: "resolution",
            filter: { type: "battlefield" },
            count: { exact: 1 },
            bind: "field",
          },
          {
            kind: "playToken",
            token: "Bomb",
            count: 3,
            location: { bound: "field" },
          },
        ],
      },
    },
  ],
};
