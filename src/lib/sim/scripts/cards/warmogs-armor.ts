import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
export const WARMOGS_ARMOR: CardScript = {
  name: "Warmog's Armor",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
};
