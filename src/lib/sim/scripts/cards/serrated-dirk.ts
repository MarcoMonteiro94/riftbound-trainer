import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: [Assault 2]
export const SERRATED_DIRK: CardScript = {
  name: "Serrated Dirk",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
  effectText: [
    {
      id: "attachedAssault",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "assault", value: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
