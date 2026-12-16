import type { CardScript } from "../schema";

/**
 * "[Action]. Choose a friendly gear. Deal damage equal to its Energy cost to a
 * unit at a battlefield."
 */
export const IMPROVISED_PROJECTILE: CardScript = {
  name: "Improvised Projectile",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "gear", controller: "friendly" },
        count: { exact: 1 },
        bind: "gear",
      },
      {
        kind: "choose",
        filter: { type: "unit", location: "battlefield" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "deal",
        target: { bound: "unit" },
        amount: { costOf: { bound: "gear" }, part: "energy" },
      },
    ],
  },
};
