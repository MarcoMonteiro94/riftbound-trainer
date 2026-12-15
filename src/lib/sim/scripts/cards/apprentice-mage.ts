import type { CardScript } from "../schema";

/**
 * "[Empower] [2]. When I become [Empowered], [Predict 2].
 * [Empowered][>] I have +1 Might."
 */
export const APPRENTICE_MAGE: CardScript = {
  name: "Apprentice Mage",
  abilities: [
    {
      id: "onEmpoweredPredict",
      kind: "triggered",
      trigger: { event: "becameEmpowered", filter: { self: true } },
      effect: { kind: "predict", amount: 2 },
    },
  ],
  keywords: [
    { id: "empower", value: { energy: 2 } },
    {
      id: "empowered",
      ability: {
        id: "empoweredMight",
        kind: "passive",
        effects: [
          {
            affects: "self",
            op: { kind: "modifyMight", amount: 1 },
            duration: "whileSourceOnBoard",
          },
        ],
      },
    },
  ],
};
