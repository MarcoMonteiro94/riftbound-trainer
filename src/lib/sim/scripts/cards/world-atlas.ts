import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_mind: (:rb_rune_mind:: Attach this to a unit you control.)" */
export const WORLD_ATLAS: CardScript = {
  name: "World Atlas",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["mind"] } }],
};
