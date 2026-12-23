import type { CardScript } from "../schema";

/**
 * "Play a 2 [M] Sand Soldier unit token for each Equipment you control. Then
 * do this: Ready up to two of them." (errata oficial) The ready is a Reflexive
 * Trigger (388.1) in its own chain item after the tokens; "up to two" lets
 * the controller choose zero, one or two of them while it resolves.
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
              count: { upTo: 2 },
              bind: "chosen",
            },
            { kind: "ready", target: { bound: "chosen" } },
          ],
        },
      },
    ],
  },
};
