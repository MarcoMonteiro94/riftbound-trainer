import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_calm: (:rb_rune_calm:: Attach this to a unit you control.)" */
export const HAND_HAMMER: CardScript = {
  name: "Hand Hammer",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
};
