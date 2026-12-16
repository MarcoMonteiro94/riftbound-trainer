import type { CardScript } from "../schema";

/**
 * "You may pay [1] as an additional cost to play me.
 * When you play me, if you paid the additional cost, buff me."
 */
export const SEA_MONKEY: CardScript = {
  name: "Sea Monkey",
  abilities: [
    {
      id: "onPlayBuffIfPaid",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "energy" },
      },
      effect: { kind: "buff", target: "self" },
    },
  ],
  additionalCosts: [{ id: "energy", optional: true, cost: { energy: 1 } }],
};
