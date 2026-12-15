import type { CardScript } from "../schema";

/** "When I hold, play two Gold gear tokens exhausted." */
export const EMINENT_BENEFACTOR: CardScript = {
  name: "Eminent Benefactor",
  abilities: [
    {
      id: "onHoldGold",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 2, location: "base", exhausted: true },
    },
  ],
};
