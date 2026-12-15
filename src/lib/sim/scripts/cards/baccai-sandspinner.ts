import type { CardScript } from "../schema";

/**
 * "[Empower] [5]. This ability costs [3] less if you control 4 or fewer runes.
 * [Empowered][>] I have [Deflect] and [Assault 2]."
 */
export const BACCAI_SANDSPINNER: CardScript = {
  name: "Baccai Sandspinner",
  abilities: [
    {
      id: "empowerDiscount",
      kind: "passive",
      condition: {
        kind: "count",
        filter: { type: "rune", controller: "friendly" },
        compare: { op: "lte", value: 4 },
      },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", appliesTo: "activated", discount: { amount: 3 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [
    { id: "empower", value: { energy: 5 } },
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
            op: { kind: "grantKeyword", keyword: { id: "assault", value: 2 } },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
