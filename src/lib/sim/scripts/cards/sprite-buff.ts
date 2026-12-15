import type { CardScript } from "../schema";

/** "[Temporary] (Kill me at the start of your Beginning Phase, before scoring.)" */
export const SPRITE_BUFF: CardScript = {
  name: "Sprite // Buff",
  abilities: [],
  keywords: [{ id: "temporary" }],
};
