import type { CardScript } from "../schema";

/**
 * "[Ambush]. I can be played to a battlefield where there are enemy units
 * (even if you don't have units there)."
 */
export const RENGAR_TROPHY_HUNTER: CardScript = {
  name: "Rengar - Trophy Hunter",
  abilities: [
    {
      id: "playToEnemyUnitsBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            occupiedByUnits: "enemy",
            types: ["unit"],
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "ambush" }],
};
