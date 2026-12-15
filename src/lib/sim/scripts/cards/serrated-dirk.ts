import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)" */
export const SERRATED_DIRK: CardScript = {
  name: "Serrated Dirk",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
};
