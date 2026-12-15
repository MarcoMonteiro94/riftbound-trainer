import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)" */
export const RECURVE_BOW: CardScript = {
  name: "Recurve Bow",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
};
