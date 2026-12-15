import type { CardScript } from "../schema";

/**
 * "[Empower] [12]. This ability costs [1] less for each rune you control.
 * [Empowered][>] I have +3 Might."
 */
export const FROSTCOAT_MOTHER: CardScript = {
  name: "Frostcoat Mother",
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
            discount: { amount: { countOf: { type: "rune", controller: "friendly" } } },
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
            op: { kind: "modifyMight", amount: 3 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
