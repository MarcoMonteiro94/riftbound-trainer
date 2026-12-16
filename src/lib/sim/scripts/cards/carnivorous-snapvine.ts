import type { CardScript } from "../schema";

/**
 * "When you play me, choose an enemy unit at a battlefield. We deal damage
 * equal to our Mights to each other."
 */
export const CARNIVOROUS_SNAP_VINE: CardScript = {
  name: "Carnivorous Snapvine",
  abilities: [
    {
      id: "onPlayDuel",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "battlefield" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "deal", target: { bound: "enemy" }, amount: { mightOf: "self" } },
          { kind: "deal", target: "self", amount: { mightOf: { bound: "enemy" } } },
        ],
      },
    },
  ],
};
