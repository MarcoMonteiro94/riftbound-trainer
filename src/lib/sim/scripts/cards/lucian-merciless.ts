import type { CardScript } from "../schema";

/**
 * "[Weaponmaster]. The first time I conquer each turn, ready me."
 */
export const LUCIAN_MERCILESS: CardScript = {
  name: "Lucian - Merciless",
  abilities: [
    {
      id: "firstConquerReadyMe",
      kind: "triggered",
      limit: { per: "turn", times: 1 },
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "ready", target: "self" },
    },
  ],
  keywords: [{ id: "weaponmaster" }],
};
