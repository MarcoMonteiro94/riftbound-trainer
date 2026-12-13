import type { CardScript } from "../schema";

/**
 * "When I move to a battlefield, play a 1 Might Recruit unit token here.": the token joins it at
 * that battlefield (the unit is there once the move is done).
 */
export const NOXIAN_DRUMMER: CardScript = {
  name: "Noxian Drummer",
  abilities: [
    {
      id: "recruit",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "playToken", token: "Recruit", count: 1, location: "here" },
    },
  ],
};
