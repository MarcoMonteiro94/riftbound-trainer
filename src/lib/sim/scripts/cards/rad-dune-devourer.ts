import type { CardScript } from "../schema";

/**
 * "You may kill a friendly unit as an additional cost to play me. If you do,
 * I cost [2] less. [Deflect]."
 */
export const DUNE_DEVOURER: CardScript = {
  name: "Dune Devourer",
  abilities: [],
  keywords: [{ id: "deflect" }],
  additionalCosts: [
    {
      id: "kill",
      optional: true,
      cost: { kill: { count: 1, filter: { type: "unit", controller: "friendly" } } },
      paid: [{ discount: { component: "energy", amount: 2 } }],
    },
  ],
};
