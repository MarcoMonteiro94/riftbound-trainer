import type { CardScript } from "../schema";

/**
 * "When another non-Recruit unit you control dies, play a 1 Might Recruit unit
 * token into your base."
 */
export const VIKTOR_LEADER: CardScript = {
  name: "Viktor - Leader",
  abilities: [
    {
      id: "onNonRecruitDeath",
      kind: "triggered",
      trigger: {
        event: "unitKilled",
        filter: {
          type: "unit",
          controller: "friendly",
          self: false,
          not: { tags: ["Recruit"] },
        },
      },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
  ],
};
