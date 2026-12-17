import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: [Deflect]
export const HEXDRINKER: CardScript = {
  name: "Hexdrinker",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
  effectText: [
    {
      id: "attachedDeflect",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "grantKeyword", keyword: { id: "deflect" } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
