import type { CardScript } from "../schema";

/**
 * "[Hunt 2]. [Level 3][>] I have +1 Might and [Ganking]."
 * The Level passive is the keyword's dependent ability (824).
 */
export const GUSTWALKER: CardScript = {
  name: "Gustwalker",
  abilities: [],
  keywords: [
    { id: "hunt", value: 2 },
    {
      id: "level",
      value: 3,
      ability: {
        id: "levelMightAndGanking",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "ganking" } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
