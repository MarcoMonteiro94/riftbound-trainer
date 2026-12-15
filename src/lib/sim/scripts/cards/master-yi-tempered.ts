import type { CardScript } from "../schema";

/** "[Hunt 2]. [Level 6][>] I have [Deflect] and [Ganking]." */
export const MASTER_YI_TEMPERED: CardScript = {
  name: "Master Yi - Tempered",
  abilities: [],
  keywords: [
    { id: "hunt", value: 2 },
    {
      id: "level",
      value: 6,
      ability: {
        id: "levelDeflectGanking",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "deflect" } },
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
