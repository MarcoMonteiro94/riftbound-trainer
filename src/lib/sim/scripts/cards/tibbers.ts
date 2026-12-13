import type { CardScript } from "../schema";

/** "When you play me, deal 3 to all units at battlefields." No choice: every unit, both sides. */
export const TIBBERS: CardScript = {
  name: "Tibbers",
  abilities: [
    {
      id: "onPlayDealAll",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "deal", target: { type: "unit", location: "battlefield" }, amount: 3 },
    },
  ],
};
