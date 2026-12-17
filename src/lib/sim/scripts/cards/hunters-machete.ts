import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: [Hunt]
export const HUNTERS_MACHETE: CardScript = {
  name: "Hunter's Machete",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
  effectText: [
    {
      id: "attachedHunt",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "hunt" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
