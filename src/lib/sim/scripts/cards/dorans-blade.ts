import type { CardScript } from "../schema";

/** "[Equip] [body]." */
export const DORANS_BLADE: CardScript = {
  name: "Doran's Blade",
  abilities: [],
  keywords: [{ id: "equip", value: { power: ["body"] } }],
};
