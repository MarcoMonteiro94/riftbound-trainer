import type { CardScript } from "../schema";

/** "[Equip] :rb_rune_fury: (:rb_rune_fury:: Attach this to a unit you control.)" */
export const PENDULUM_BLADE: CardScript = {
  name: "Pendulum Blade",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["fury"] } }],
};
