import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
export const TRINITY_FORCE: CardScript = {
  name: "Trinity Force",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
};
