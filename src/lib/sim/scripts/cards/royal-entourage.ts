import type { CardScript } from "../schema";

/** "When you play me, ready or exhaust a legend." */
export const ROYAL_ENTOURAGE: CardScript = {
  name: "Royal Entourage",
  abilities: [
    {
      id: "onPlayReadyOrExhaustLegend",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          {
            kind: "sequence",
            steps: [
              { kind: "choose", filter: { type: "legend" }, count: { exact: 1 }, bind: "legend" },
              { kind: "ready", target: { bound: "legend" } },
            ],
          },
          {
            kind: "sequence",
            steps: [
              { kind: "choose", filter: { type: "legend" }, count: { exact: 1 }, bind: "legend" },
              { kind: "exhaust", target: { bound: "legend" } },
            ],
          },
        ],
      },
    },
  ],
};
