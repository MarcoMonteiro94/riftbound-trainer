import type { CardScript } from "../schema";

/** "When you play me, return all units with 2 :rb_might: or less to their owners' hands." */
export const ANGLER_BEAST: CardScript = {
  name: "Angler Beast",
  abilities: [
    {
      id: "onPlayReturnSmallUnits",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "returnToHand",
        target: { type: "unit", might: { op: "lte", value: 2 } },
      },
    },
  ],
};
