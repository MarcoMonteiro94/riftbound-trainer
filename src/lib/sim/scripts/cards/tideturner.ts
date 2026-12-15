import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me, you may choose a friendly unit. Move me to its
 * location and it to my original location." `bindFrom` keeps this unit's
 * original Location for the second Move; choosing none (up to 1) declines the
 * swap, including when there is no friendly unit.
 */
export const TIDETURNER: CardScript = {
  name: "Tideturner",
  keywords: [{ id: "hidden" }],
  abilities: [
    {
      id: "swapLocations",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly" },
            count: { upTo: 1 },
            bind: "other",
          },
          {
            kind: "move",
            units: "self",
            to: { locationOf: { bound: "other" } },
            bindFrom: "origin",
          },
          {
            kind: "move",
            units: { bound: "other" },
            to: { boundLocation: "origin" },
          },
        ],
      },
    },
  ],
};
