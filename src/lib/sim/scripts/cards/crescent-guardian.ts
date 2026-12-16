import type { CardScript } from "../schema";

/**
 * "If you've played a spell this turn, you may pay [chaos] as an additional
 * cost to play me. If you do, I enter ready."
 */
export const CRESCENT_GUARDIAN: CardScript = {
  name: "Crescent Guardian",
  abilities: [
    {
      id: "enterReadyIfPaid",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "paidAdditional", id: "chaos" },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
  ],
  additionalCosts: [
    {
      id: "chaos",
      optional: true,
      condition: {
        kind: "playedThisTurn",
        whose: "you",
        type: "spell",
        compare: { op: "gte", value: 1 },
      },
      cost: { power: ["chaos"] },
    },
  ],
};
