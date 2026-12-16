import type { CardScript } from "../schema";

/**
 * "As you play me, you may kill any number of friendly units as an additional
 * cost. Reduce my cost by [order] for each killed this way. [Deflect] [Ganking]"
 */
export const COMMANDER_LEDROS: CardScript = {
  name: "Commander Ledros",
  abilities: [],
  keywords: [{ id: "deflect" }, { id: "ganking" }],
  additionalCosts: [
    {
      id: "kill",
      optional: true,
      cost: { kill: { count: "anyNumber", filter: { type: "unit", controller: "friendly" } } },
      paid: [{ discount: { component: "power", perPaid: 1 } }],
    },
  ],
};
