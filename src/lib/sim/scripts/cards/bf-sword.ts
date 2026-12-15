import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_order: (:rb_rune_order:: Attach this to a unit you control.)" */
export const BF_SWORD: CardScript = {
  name: "B.F. Sword",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["order"] } }],
};
