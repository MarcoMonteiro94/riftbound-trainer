import type { CardScript } from "../schema";

/** "For each player, the first time each turn a non–token unit they control dies here, they play a 1 Might Recruit unit token to their base." */
export const BLACK_ROSE_SANCTUM: CardScript = {
  name: "Black Rose Sanctum",
  abilities: [
    {
      id: "firstNonTokenDeathPlayRecruit",
      kind: "triggered",
      limit: { per: "turn", times: 1, perPlayer: true },
      actor: "eventPlayer",
      trigger: {
        event: "unitKilled",
        filter: { type: "unit", token: false, location: "here" },
      },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "base" },
    },
  ],
};
