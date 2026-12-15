import type { CardScript } from "../schema";

/** "[Reaction]. [Assault 2]. I can be played to a battlefield you're attacking." */
export const RENGAR_POUNCING: CardScript = {
  name: "Rengar - Pouncing",
  abilities: [
    {
      id: "playToAttackedBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            attackingBattlefield: true,
            types: ["unit"],
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "assault", value: 2 }],
};
