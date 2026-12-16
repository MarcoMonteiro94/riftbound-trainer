import type { CardScript } from "../schema";

/**
 * "[Empower] [3]. I can be [Empowered] up to three times. I have +2 Might for
 * each time I'm [Empowered]. While I'm [Empowered] three times, I have
 * [Deflect 3] and [Ganking]."
 */
export const KAYLE_JUSTIFIED: CardScript = {
  name: "Kayle - Justified",
  abilities: [
    {
      id: "empoweredThreeTimes",
      kind: "passive",
      condition: { kind: "empowerTimes", compare: { op: "gte", value: 3 } },
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "deflect", value: 3 } },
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
  empowerLimit: 3,
  keywords: [
    { id: "empower", value: { energy: 3 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: {
              kind: "modifyMight",
              amount: {
                multiply: { factor: 2, amount: { empowerTimesOf: "self" } },
              },
            },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
