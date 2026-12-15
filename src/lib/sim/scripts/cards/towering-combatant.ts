import type { CardScript } from "../schema";

/** "[Shield 2] (+2 :rb_might: while I'm a defender). [Tank]." */
export const TOWERING_COMBATANT: CardScript = {
  name: "Towering Combatant",
  abilities: [],
  keywords: [{ id: "shield", value: 2 }, { id: "tank" }],
};
