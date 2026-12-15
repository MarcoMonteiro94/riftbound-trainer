import type { CardScript } from "../schema";

/** "[Empower] [2]. [Empowered][>] I have +1 Might and [Ganking]." */
export const KINKOU_LIFEBLADE: CardScript = {
  name: "Kinkou Lifeblade",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 2 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredText",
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
