import type { CardScript } from "../schema";

/**
 * "As an additional cost to play a spell, you may exhaust me and three
 * friendly units to reduce the cost of the spell by [2]."
 */
export const SERAPHINE_STARRY_EYED_SONGSTRESS: CardScript = {
  name: "Seraphine - Starry-Eyed Songstress",
  abilities: [
    {
      id: "spellOptionalDiscount",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: { type: "spell" },
            additional: {
              cost: {
                exhaustSelf: true,
                exhaust: { count: 3, filter: { type: "unit", controller: "friendly" } },
              },
              optional: true,
              discount: { energy: 2 },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
