import type { CardScript } from "../schema";

/** "When you play me, play a 2 Might Sand Soldier unit token here." */
export const ROYAL_GUARD: CardScript = {
  name: "Royal Guard",
  abilities: [
    {
      id: "onPlaySandSoldier",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Sand Soldier", count: 1, location: "here" },
    },
  ],
};
