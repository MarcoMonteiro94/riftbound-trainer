import type { CardScript } from "../schema";

/**
 * "[Equip] [calm]." Effect Text (136) da unidade equipada:
 * "[Level 3][>] I have an additional +1 Might."
 */
export const SOUL_SWORD: CardScript = {
  name: "Soul Sword",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
  effectText: [
    {
      id: "level3Might",
      kind: "passive",
      condition: { kind: "xp", whose: "you", compare: { op: "gte", value: 3 } },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyMight", amount: 1 },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
