import type { CardScript } from "../schema";

/**
 * "[Empower] [12]. This ability costs [1] less for each rune you control.
 * [Empowered][>] I have [Deflect] and [Shield 3]."
 */
export const GRUMPY_ROCKBEAR: CardScript = {
  name: "Grumpy Rockbear",
  abilities: [
    {
      id: "empowerDiscount",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: {
            kind: "modifyCost",
            appliesTo: "activated",
            discount: {
              amount: { countOf: { type: "rune", controller: "friendly" } },
            },
          },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [
    { id: "empower", value: { energy: 12 } },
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
