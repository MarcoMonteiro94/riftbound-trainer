import type { CardScript } from "../schema";

/** "[Assault 2], [Shield 2]": +2 Might as an attacker or as a defender (807, 814). */
export const GAREN_RUGGED: CardScript = {
  name: "Garen - Rugged",
  abilities: [],
  keywords: [
    { id: "assault", value: 2 },
    { id: "shield", value: 2 },
  ],
};
