import type { CardScript } from "../schema";

/** "When you play me, buff another friendly unit." */
export const PIT_ROOKIE: CardScript = {
  name: "Pit Rookie",
  abilities: [
    {
      id: "onPlayBuffAnother",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "buff", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
