import type { CardScript } from "../schema";

/**
 * "Any amount of your damage is enough to kill enemy units. When you play me,
 * choose up to one enemy unit at each location. Deal 1 to them."
 */
export const ELDER_DRAGON: CardScript = {
  name: "Elder Dragon",
  abilities: [
    {
      id: "anyDamageKills",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "anyDamageKills" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
    {
      id: "onPlayDamageAtEachLocation",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "chooseEachLocation",
            filter: { type: "unit", controller: "enemy" },
            count: { upTo: 1 },
            bind: "enemies",
          },
          { kind: "deal", target: { bound: "enemies" }, amount: 1 },
        ],
      },
    },
  ],
};
