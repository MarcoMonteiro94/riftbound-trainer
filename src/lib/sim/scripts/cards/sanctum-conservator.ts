import type { CardScript } from "../schema";

/**
 * "When you play a card with Energy cost :rb_energy_7: or more, ready me."
 */
export const SANCTUM_CONSERVATOR: CardScript = {
  name: "Sanctum Conservator",
  abilities: [
    {
      id: "onExpensiveCardReadyMe",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { cost: { op: "gte", value: 7 } },
      },
      effect: { kind: "ready", target: "self" },
    },
  ],
};
