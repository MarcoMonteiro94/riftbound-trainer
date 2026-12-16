import type { CardScript } from "../schema";

/** "For each player, the first unit or gear they play here on their turn costs [1] less." */
export const HUNTERS_CIRCLE: CardScript = {
  name: "Hunters' Circle",
  abilities: [
    {
      id: "firstPlayedHereDiscount",
      kind: "passive",
      effects: [
        {
          affects: { player: "you" },
          op: {
            kind: "modifyCost",
            onlyCards: { type: ["unit", "gear"] },
            playedHere: true,
            firstPlayedHereThisTurn: true,
            onOwnTurn: true,
            discount: { component: "energy", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
        {
          affects: { player: "opponent" },
          op: {
            kind: "modifyCost",
            onlyCards: { type: ["unit", "gear"] },
            playedHere: true,
            firstPlayedHereThisTurn: true,
            onOwnTurn: true,
            discount: { component: "energy", amount: 1 },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
