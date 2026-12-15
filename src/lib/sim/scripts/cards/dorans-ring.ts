import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_chaos: (:rb_rune_chaos:: Attach this to a unit you control.)" */
export const DORANS_RING: CardScript = {
  name: "Doran's Ring",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["chaos"] } }],
};
