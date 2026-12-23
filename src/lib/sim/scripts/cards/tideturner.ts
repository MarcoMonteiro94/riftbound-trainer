import type { CardScript } from "../schema";

/**
 * "[Hidden]. When you play me, you may choose a unit you control at another
 * location. Move me to its location and it to my original location."
 * The wording with "at another location" is the Core Rules' own (811.1.d.3,
 * example), which makes the choice free when played from face down. `bindFrom` keeps this unit's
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
            filter: { type: "unit", controller: "friendly", not: { location: "here" } },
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
