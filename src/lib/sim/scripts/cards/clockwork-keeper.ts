import type { CardScript } from "../schema";

/**
 * "As you play me, you may pay [calm] as an additional cost. If you do, draw 1."
 */
export const CLOCKWORK_KEEPER: CardScript = {
  name: "Clockwork Keeper",
  abilities: [
    {
      id: "onPlayDrawIfPaid",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: { kind: "paidAdditional", id: "calm" },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
  additionalCosts: [{ id: "calm", optional: true, cost: { power: ["calm"] } }],
};
