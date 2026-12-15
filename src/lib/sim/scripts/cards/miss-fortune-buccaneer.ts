import type { CardScript } from "../schema";
import { PLAY_TO_OPEN_BATTLEFIELD } from "./play-to-open-battlefield";

/**
 * "You may play me to an open battlefield. Friendly units may be played to open battlefields."
 */
export const MISS_FORTUNE_BUCCANEER: CardScript = {
  name: "Miss Fortune - Buccaneer",
  abilities: [
    PLAY_TO_OPEN_BATTLEFIELD,
    {
      id: "friendlyOpenBattlefields",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "permission",
            toLocation: "battlefield",
            openOnly: true,
            types: ["unit"],
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
