import type { CardScript } from "../schema";

/** "You may play me to an occupied enemy battlefield." */
export const DAUNTLESS_VANGUARD: CardScript = {
  name: "Dauntless Vanguard",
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
};
