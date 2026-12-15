import type { CardScript } from "../schema";

/**
 * "[Empower] [3]. [Empowered][>] Your spells cost [1][A] less, to a minimum of
 * [1]."
 */
export const APPLIED_RESEARCHERS: CardScript = {
  name: "Applied Researchers",
  abilities: [],
  keywords: [
    { id: "empower", value: { energy: 3 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredSpellDiscount",
        kind: "passive",
        effects: [
          {
            affects: { player: "you" },
            op: {
              kind: "modifyCost",
              sourceType: "spell",
              discount: { component: "energy", amount: 1, min: 1 },
            },
            duration: "whileSourceOnBoard",
          },
          {
            affects: { player: "you" },
            op: {
              kind: "modifyCost",
              sourceType: "spell",
              discount: { component: "power", amount: 1 },
            },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
