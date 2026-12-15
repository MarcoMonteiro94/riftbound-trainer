import type { CardScript } from "../schema";

/** "When I conquer, play a Gold gear token exhausted." */
export const PLUNDERING_PORO: CardScript = {
  name: "Plundering Poro",
  abilities: [
    {
      id: "onConquerPlayGold",
      kind: "triggered",
      trigger: { event: "scored", method: "conquer", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 1, location: "base", exhausted: true },
    },
  ],
};
