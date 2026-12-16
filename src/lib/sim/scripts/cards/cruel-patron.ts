import type { CardScript } from "../schema";

/** "As an additional cost to play me, kill a friendly unit." */
export const CRUEL_PATRON: CardScript = {
  name: "Cruel Patron",
  abilities: [],
  additionalCosts: [
    {
      id: "kill",
      cost: { kill: { filter: { type: "unit", controller: "friendly" } } },
    },
  ],
};
