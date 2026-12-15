import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_calm:." */
export const GUARDIAN_ANGEL: CardScript = {
  name: "Guardian Angel",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
};
