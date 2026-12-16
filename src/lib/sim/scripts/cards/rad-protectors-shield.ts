import type { CardScript } from "../schema";

/**
 * "[Quick-Draw]. [Equip] [1]. Attached: +1 Might, [Tank]."
 */
export const PROTECTORS_SHIELD: CardScript = {
  name: "Protector's Shield",
  abilities: [],
  keywords: [{ id: "quickDraw" }, { id: "equip", value: { energy: 1 } }, { id: "tank" }],
  mightBonus: 1,
  effectText: [
    {
      id: "attachedTank",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "tank" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
