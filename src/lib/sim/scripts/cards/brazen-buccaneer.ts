import type { CardScript } from "../schema";

/** "As you play me, you may discard 1 as an additional cost. If you do, reduce my cost by [2]." */
export const BRAZEN_BUCCANEER: CardScript = {
  name: "Brazen Buccaneer",
  abilities: [],
  additionalCosts: [
    {
      id: "discard",
      optional: true,
      cost: { discard: { count: 1 } },
      paid: [{ discount: { amount: 2 } }],
    },
  ],
};
