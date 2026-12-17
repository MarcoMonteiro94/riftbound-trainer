import type { CardScript } from "../schema";

/** "[Quick-Draw]. [Equip] [mind]." */
// Effect Text (136) da unidade equipada: [Shield 2]
export const CLOTH_ARMOR: CardScript = {
  name: "Cloth Armor",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["mind"] } }],
  effectText: [
    {
      id: "attachedShield",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "shield", value: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
