import type { CardScript } from "../schema";

/**
 * "Any player may pay [rainbow][rainbow] as an additional cost to play a
 * Dragon. If they do, they play it to this battlefield."
 */
export const DRAGON_ROOST: CardScript = {
  name: "Dragon Roost",
  abilities: [
    {
      id: "dragonRoostCost",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: { type: "unit", tags: ["Dragon"] },
            additional: {
              cost: { power: ["A", "A"] },
              optional: true,
              toSourceBattlefield: true,
            },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            onlyCards: { type: "unit", tags: ["Dragon"] },
            additional: {
              cost: { power: ["A", "A"] },
              optional: true,
              toSourceBattlefield: true,
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
