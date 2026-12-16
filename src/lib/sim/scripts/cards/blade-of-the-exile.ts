import type { CardScript } from "../schema";

/** "[Equip] – [A] or exhaust a friendly unit. [Ganking]." */
export const BLADE_OF_THE_EXILE: CardScript = {
  name: "Blade of the Exile",
  abilities: [],
  keywords: [
    {
      id: "equip",
      value: { power: ["A"] },
      alternativeCosts: [{ exhaust: { filter: { type: "unit", controller: "friendly" } } }],
    },
    { id: "ganking" },
  ],
};
