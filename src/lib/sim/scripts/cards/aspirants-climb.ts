import type { CardScript } from "../schema";

/** "Increase the points needed to win the game by 1." */
export const ASPIRANTS_CLIMB: CardScript = {
  name: "Aspirant's Climb",
  abilities: [
    {
      id: "increaseVictoryScore",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "victoryScore", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
