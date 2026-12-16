import type { CardScript } from "../schema";

/**
 * "[Accelerate]. I have [Assault] equal to the number of enemy units here.
 * (+1 Might while I'm an attacker for each instance of Assault.)" The passive
 * grants a keyword whose value is read from the board on every query.
 */
export const ANCIENT_WARMONGER: CardScript = {
  name: "Ancient Warmonger",
  abilities: [
    {
      id: "assaultPerEnemyHere",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "grantKeyword",
            keyword: {
              id: "assault",
              value: { countOf: { type: "unit", controller: "enemy", location: "here" } },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "accelerate" }],
};
