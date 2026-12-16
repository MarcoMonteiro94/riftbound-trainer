import type { KeywordInstance } from "@/lib/sim/engine";
import type { CardScript } from "../schema";

const costLess = (
  level: number,
  energy: number,
  power: number,
  insteadOf?: number,
): KeywordInstance[] => [
  {
    id: "level",
    value: level,
    ability: {
      id: `level${level}Cost`,
      kind: "passive",
      ...(insteadOf === undefined
        ? {}
        : {
            condition: {
              kind: "not" as const,
              condition: {
                kind: "xp" as const,
                whose: "you" as const,
                compare: { op: "gte" as const, value: insteadOf },
              },
            },
          }),
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { component: "energy", amount: energy } },
          duration: "whileSourceOnBoard",
        },
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { component: "power", amount: power } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  },
];

/**
 * "[Level 3][>] I cost [2][calm] less. [Level 6][>] I cost [4][calm][calm]
 * less instead. [Level 11][>] I cost [6][calm][calm][calm] less instead.
 * [Level 16][>] I can't be chosen by enemy spells and abilities."
 */
export const MASTER_YI_UNSTOPPABLE: CardScript = {
  name: "Master Yi - Unstoppable",
  abilities: [],
  keywords: [
    ...costLess(3, 2, 1, 6),
    ...costLess(6, 4, 2, 11),
    ...costLess(11, 6, 3),
    {
      id: "level",
      value: 16,
      ability: {
        id: "level16Untargetable",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "untargetable", by: "enemy" },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
