import type { CardScript } from "../schema";

/**
 * "[Accelerate]. [Ganking]. The first time I move each turn, you may ready
 * something else that's exhausted."
 */
export const MISS_FORTUNE_CAPTAIN: CardScript = {
  name: "Miss Fortune - Captain",
  abilities: [
    {
      id: "firstMoveMayReadyOther",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { exhausted: true, not: { self: true } },
              count: { exact: 1 },
              bind: "other",
            },
            { kind: "ready", target: { bound: "other" } },
          ],
        },
      },
    },
  ],
  keywords: [{ id: "accelerate" }, { id: "ganking" }],
};
