import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_chaos:." */
// Effect Text (136) da unidade equipada: [Ganking]
export const BOOTS_OF_SWIFTNESS: CardScript = {
  name: "Boots of Swiftness",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["chaos"] } }],
  effectText: [
    {
      id: "attachedGanking",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "ganking" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
