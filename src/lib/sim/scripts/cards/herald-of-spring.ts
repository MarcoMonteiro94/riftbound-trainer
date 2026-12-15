import type { CardScript } from "../schema";

/**
 * "[Hunt] (When I conquer or hold, gain 1 XP).
 * When you play me, gain 2 XP."
 */
export const HERALD_OF_SPRING: CardScript = {
  name: "Herald of Spring",
  abilities: [
    {
      id: "onPlayGainXp",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: { kind: "gainXp", amount: 2 },
    },
  ],
  keywords: [{ id: "hunt" }],
};
