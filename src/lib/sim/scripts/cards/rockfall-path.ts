import type { CardScript } from "../schema";

/** "Units can't be played here." */
export const ROCKFALL_PATH: CardScript = {
  name: "Rockfall Path",
  abilities: [
    {
      id: "noUnitsPlayedHere",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: { kind: "restriction", action: "playUnitToBattlefield", at: "here" },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: { kind: "restriction", action: "playUnitToBattlefield", at: "here" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
