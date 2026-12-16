import type { CardScript } from "../schema";

/** "If you've gained XP this turn, I have +1 Might and [Ganking]." */
export const WILY_NEWTFISH: CardScript = {
  name: "Wily Newtfish",
  abilities: [
    {
      id: "gainedXpThisTurnBonus",
      kind: "passive",
      condition: {
        kind: "turnCounter",
        event: "xpGained",
        whose: "you",
        compare: { op: "gte", value: 1 },
      },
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
  ],
};
