import type { CardScript } from "../schema";

/**
 * "[Equip] [3][rainbow]. This ability's Energy cost is reduced by the Might
 * of the unit you choose."
 */
// Effect Text (136) da unidade equipada: When I conquer, if you assigned 3 or more excess damage, draw 1.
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
  effectText: [
    {
      id: "attachedConquerExcessDraw",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
