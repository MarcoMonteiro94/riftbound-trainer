import type { CardScript } from "../schema";

/**
 * "When I conquer, if you assigned 3 or more excess damage, play two Gold gear
 * tokens exhausted."
 */
export const YETI_BRAWLER: CardScript = {
  name: "Yeti Brawler",
  abilities: [
    {
      id: "onConquerExcessGold",
      kind: "triggered",
      trigger: {
        event: "scored",
        method: "conquer",
        filter: { self: true },
        condition: {
          kind: "excessDamageAssigned",
          whose: "you",
          compare: { op: "gte", value: 3 },
        },
      },
      effect: { kind: "playToken", token: "Gold", count: 2, location: "base", exhausted: true },
    },
  ],
};
