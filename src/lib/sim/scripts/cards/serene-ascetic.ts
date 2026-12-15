import type { CardScript } from "../schema";

/**
 * "[Empower] [3]. [Empowered][>] I have [Deflect] and [Shield 3]."
 */
export const SERENE_ASCETIC: CardScript = {
  name: "Serene Ascetic",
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
            op: { kind: "grantKeyword", keyword: { id: "deflect" } },
            duration: "whileSourceOnBoard",
          },
          {
            affects: "self",
            op: { kind: "grantKeyword", keyword: { id: "shield", value: 3 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
