import type { CardScript } from "../schema";

/**
 * "If you have two or fewer cards in your hand, I enter ready.
 * When I hold, draw 2."
 */
export const DUNEBREAKER: CardScript = {
  name: "Dunebreaker",
  abilities: [
    {
      id: "enterReadyWithSmallHand",
      kind: "replacement",
      event: "enterBoard",
      filter: { self: true },
      condition: { kind: "handSize", whose: "you", compare: { op: "lte", value: 2 } },
      mode: "as",
      replaceWith: [{ kind: "modifyEntry", exhausted: false }],
    },
    {
      id: "onHoldDrawTwo",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "draw", amount: 2 },
    },
  ],
};
