import type { CardScript } from "../schema";

/** "If you've discarded a card this turn, I have [Assault] and [Ganking]." */
export const RAGING_SOUL: CardScript = {
  name: "Raging Soul",
  abilities: [
    {
      id: "discardedThisTurnAssaultGanking",
      kind: "passive",
      condition: {
        kind: "turnCounter",
        event: "discarded",
        whose: "you",
        compare: { op: "gte", value: 1 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "assault" } },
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
