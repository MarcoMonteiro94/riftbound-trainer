import type { CardScript } from "../schema";

/** "I cost [2] less for each battlefield you've conquered this turn." */
export const BLOODSCENT_SWARM: CardScript = {
  name: "Bloodscent Swarm",
  abilities: [
    {
      id: "costsLessPerConqueredBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: {
              amount: {
                multiply: {
                  factor: 2,
                  amount: { countOf: { type: "battlefield", conqueredThisTurn: true } },
                },
              },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
