import type { CardScript } from "../schema";

/**
 * "Once each turn, while I'm at a battlefield, you may pay [1][rainbow] less
 * to play a gear." The first friendly gear played each turn costs [1][C] less
 * while Orianna is at a battlefield.
 */
export const ORIANNA_MECHANICAL_MARVEL: CardScript = {
  name: "Orianna - Mechanical Marvel",
  abilities: [
    {
      id: "firstGearCostsLess",
      kind: "passive",
      condition: { kind: "source", filter: { location: "battlefield" } },
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            firstPlayedThisTurn: { type: "gear", controller: "friendly" },
            discount: { component: "energy", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            firstPlayedThisTurn: { type: "gear", controller: "friendly" },
            discount: { component: "power", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
