import type { CardScript } from "../schema";

/** "Units can't move from here to base." */
export const VILEMAW_S_LAIR: CardScript = {
  name: "Vilemaw's Lair",
  abilities: [
    {
      id: "noMoveToBase",
      kind: "passive",
      effects: [
        {
          affects: { type: "unit", location: "here" },
          op: { kind: "restriction", action: "moveToBase" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
