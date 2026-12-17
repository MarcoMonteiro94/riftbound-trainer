import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
// Effect Text (136) da unidade equipada: When I conquer, buff me.
export const WARMOGS_ARMOR: CardScript = {
  name: "Warmog's Armor",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
  effectText: [
    {
      id: "attachedConquerBuff",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "buff", target: "self" },
    },
  ],
};
