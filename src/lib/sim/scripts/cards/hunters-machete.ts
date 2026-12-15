import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_body: (:rb_rune_body:: Attach this to a unit you control.)" */
export const HUNTERS_MACHETE: CardScript = {
  name: "Hunter's Machete",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
};
