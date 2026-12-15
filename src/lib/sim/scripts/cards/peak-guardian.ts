import type { CardScript } from "../schema";

/**
 * "When you play me, buff me. Then, if I am at a battlefield, buff all other friendly units there."
 */
export const PEAK_GUARDIAN: CardScript = {
  name: "Peak Guardian",
  abilities: [
    {
      id: "onPlayBuff",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "buff", target: "self" },
          {
            kind: "if",
            condition: { kind: "source", filter: { location: "battlefield" } },
            then: {
              kind: "buff",
              target: { type: "unit", controller: "friendly", location: "here", self: false },
            },
          },
        ],
      },
    },
  ],
};
