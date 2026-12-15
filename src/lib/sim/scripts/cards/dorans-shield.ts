import type { CardScript } from "../schema";

/** "[Equip] [calm]." */
export const DORANS_SHIELD: CardScript = {
  name: "Doran's Shield",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["calm"] } }],
};
