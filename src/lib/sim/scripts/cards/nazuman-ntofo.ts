import type { CardScript } from "../schema";

/**
 * "[Equip] [1]. [Shield 2]." The attached Effect Text gives the equipped unit
 * [Shield 2] while this Equipment stays attached (435.1.c).
 */
export const NAZUMAN_NTOFO: CardScript = {
  name: "Nazuman Ntofo",
  abilities: [],
  keywords: [
    { id: "equip", value: { energy: 1 } },
    { id: "shield", value: 2 },
  ],
  effectText: [
    {
      id: "equippedShield",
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
