import type { CardScript } from "../schema";

/**
 * "Opponents must pay [rainbow] for each unit beyond the first to move
 * multiple units to my battlefield at the same time."
 */
export const MAGESEEKER_INVESTIGATOR: CardScript = {
  name: "Mageseeker Investigator",
  abilities: [
    {
      id: "opponentsPayForCrowdedMoves",
      kind: "passive",
      effects: [
        {
          affects: { player: "opponent" },
          op: {
            kind: "standardMoveCost",
            perAdditionalUnit: { power: ["A"] },
            at: "here",
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
