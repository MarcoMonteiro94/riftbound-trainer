import type { CardScript } from "../schema";

/**
 * "Play a 2 Might Sand Soldier unit token for each Equipment you control.
 * Then ready two of them."
 */
export const ARISE: CardScript = {
  name: "Arise!",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "playToken",
        token: "Sand Soldier",
        count: { countOf: { type: "gear", controller: "friendly", tags: ["Equipment"] } },
        location: "chosen",
        bind: "tokens",
      },
      {
        kind: "doThis",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              when: "resolution",
              filter: { type: "unit", in: { bound: "tokens" } },
              count: { exact: 2 },
              bind: "chosen",
            },
            { kind: "ready", target: { bound: "chosen" } },
          ],
        },
      },
    ],
  },
};
