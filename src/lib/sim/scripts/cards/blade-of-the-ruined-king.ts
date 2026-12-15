import type { CardScript } from "../schema";

/** "[Equip] — [order], Kill a friendly unit." */
export const BLADE_OF_THE_RUINED_KING: CardScript = {
  name: "Blade of the Ruined King",
  abilities: [],
  keywords: [
    {
      id: "equip",
      value: {
        power: ["order"],
        kill: { filter: { type: "unit", controller: "friendly" } },
      },
    },
  ],
};
