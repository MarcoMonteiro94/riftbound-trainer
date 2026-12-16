import type { CardScript } from "../schema";

/**
 * "When you play me or when I become exhausted, play a 1 Might Recruit unit
 * token to your base. I have +1 Might for each other exhausted unit you
 * control."
 */
export const SERAPHINE_NOT_ALONE: CardScript = {
  name: "Seraphine - Not Alone",
  abilities: [
    {
      id: "onPlayRecruit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
    {
      id: "onExhaustedRecruit",
      kind: "triggered",
      trigger: { event: "exhausted", filter: { self: true } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
    {
      id: "mightPerOtherExhausted",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyMight",
            amount: {
              countOf: {
                type: "unit",
                controller: "friendly",
                exhausted: true,
                self: false,
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
