import type { CardScript } from "../schema";

/** "Units can't move to base." */
export const MINOTAUR_RECKONER: CardScript = {
  name: "Minotaur Reckoner",
  abilities: [
    {
      id: "noUnitsMoveToBase",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit" },
          op: { kind: "restriction", action: "moveToBase" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
