import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: I can't be moved by enemy spells and abilities.
export const JAGGED_CUTLASS: CardScript = {
  name: "Jagged Cutlass",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
  effectText: [
    {
      id: "enemyCantMoveMe",
      kind: "passive",
      effects: [
        {
          affects: "self",
          op: { kind: "restriction", action: "move", by: "enemy", sourceType: "spellOrAbility" },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
};
