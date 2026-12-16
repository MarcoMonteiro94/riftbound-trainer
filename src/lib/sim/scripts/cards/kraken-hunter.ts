import type { CardScript } from "../schema";

/**
 * "[Accelerate] [Assault]. As you play me, you may spend any number of buffs
 * as an additional cost. Reduce my cost by [body] for each buff you spend."
 */
export const KRAKEN_HUNTER: CardScript = {
  name: "Kraken Hunter",
  abilities: [],
  keywords: [{ id: "accelerate" }, { id: "assault" }],
  additionalCosts: [
    {
      id: "buffs",
      optional: true,
      cost: { spendBuff: { count: "anyNumber", filter: { type: "unit", controller: "friendly" } } },
      paid: [{ discount: { component: "power", perPaid: 1 } }],
    },
  ],
};
