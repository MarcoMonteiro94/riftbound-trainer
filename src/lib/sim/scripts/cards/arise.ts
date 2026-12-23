import type { CardScript } from "../schema";

/**
 * "Play a 2 Might Sand Soldier unit token for each Equipment you control.
 * Then ready two of them." Everything resolves in one item: the text has no
 * "Do this", so there is no Reflexive Trigger (388.1) and no extra window.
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
        location: "base",
        bind: "tokens",
      },
      {
        kind: "choose",
        when: "resolution",
        filter: { type: "unit", zone: "chain", in: { bound: "tokens" } },
        count: { exact: 2 },
        bind: "chosen",
      },
      { kind: "ready", target: { bound: "chosen" } },
    ],
  },
};
