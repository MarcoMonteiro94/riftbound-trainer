import type { CardScript } from "../schema";

/** "I cost [1] less for each card you've played this turn, to a minimum of [1]." */
export const BATTERING_RAM: CardScript = {
  name: "Battering Ram",
  abilities: [
    {
      id: "costLessPerCardPlayed",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            discount: { amount: { playedThisTurn: "you" }, min: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
