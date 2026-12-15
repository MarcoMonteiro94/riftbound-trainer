import type { CardScript } from "../schema";

/** "Return all units and gear to their owners' hands." */
export const DOWNWELL: CardScript = {
  name: "Downwell",
  abilities: [],
  effect: {
    kind: "returnToHand",
    target: { type: ["unit", "gear"] },
  },
};
