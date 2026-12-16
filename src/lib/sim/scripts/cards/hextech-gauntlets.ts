import type { CardScript } from "../schema";

/**
 * "[Equip] [3][rainbow]. This ability's Energy cost is reduced by the Might
 * of the unit you choose."
 */
export const HEXTECH_GAUNTLETS: CardScript = {
  name: "Hextech Gauntlets",
  abilities: [
    {
      id: "equipCostReducedByTargetMight",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", appliesTo: "equip", discountByEquipTargetMight: true },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  keywords: [{ id: "equip", value: { energy: 3, power: ["A"] } }],
};
