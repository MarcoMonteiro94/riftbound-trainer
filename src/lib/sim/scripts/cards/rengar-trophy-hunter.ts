import type { CardScript } from "../schema";

/**
 * "[Ambush]. I can [Ambush] to a battlefield where there are enemy units, even
 * if you don't have units there." (errata, #1405): a permissão de Local leva o
 * timing [Reaction] do Ambush.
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
            timing: "reaction",
            types: ["unit"],
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "ambush" }],
};
