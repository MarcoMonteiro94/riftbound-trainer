import type { CardScript } from "../schema";

/**
 * "[Action]. Choose an enemy unit at a battlefield. Its owner places it on the
 * top or bottom of their Main Deck."
 */
export const KEEPERS_VERDICT: CardScript = {
  name: "Keeper's Verdict",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy", location: "battlefield" },
        count: { exact: 1 },
        bind: "target",
      },
      {
        kind: "putOnDeck",
        target: { bound: "target" },
        position: "chosen",
        chooser: { ownerOf: { bound: "target" } },
      },
    ],
  },
};
