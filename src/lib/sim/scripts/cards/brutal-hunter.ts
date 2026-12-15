import type { CardScript } from "../schema";

/** "[Empower] [3]. [Empowered][>] I have +2 Might and [Ganking]." */
export const BRUTAL_HUNTER: CardScript = {
  name: "Brutal Hunter",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 3 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredText",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 2 },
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
