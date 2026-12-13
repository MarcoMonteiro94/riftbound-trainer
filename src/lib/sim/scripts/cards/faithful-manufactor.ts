import type { CardScript } from "../schema";

/** "When you play me, play a 1 Might Recruit unit token here." (383.4.a, 420) */
export const FAITHFUL_MANUFACTOR: CardScript = {
  name: "Faithful Manufactor",
  abilities: [
    {
      id: "recruit",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "here" },
    },
  ],
};
