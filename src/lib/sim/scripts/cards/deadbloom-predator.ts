import type { CardScript } from "../schema";

/** "[Deflect]. You may play me to an occupied enemy battlefield." */
export const DEADBLOOM_PREDATOR: CardScript = {
  name: "Deadbloom Predator",
  abilities: [
    {
      id: "playToOccupiedEnemyBattlefield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "permission",
            toLocation: "battlefield",
            occupiedBy: "enemy",
            types: ["unit"],
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "deflect" }],
};
