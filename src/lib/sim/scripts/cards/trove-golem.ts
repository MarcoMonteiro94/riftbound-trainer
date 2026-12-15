import type { CardScript } from "../schema";

/** "When you play me, play four Gold gear tokens exhausted." */
export const TROVE_GOLEM: CardScript = {
  name: "Trove Golem",
  abilities: [
    {
      id: "onPlayGold",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Gold", count: 4, location: "base", exhausted: true },
    },
  ],
};
