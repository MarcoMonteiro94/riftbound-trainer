import type { CardScript } from "../schema";

/**
 * "[Accelerate]. When I move to a battlefield, play three 1 Might Recruit
 * unit tokens here."
 */
export const CORINA_VERAZA: CardScript = {
  name: "Corina Veraza",
  abilities: [
    {
      id: "onMoveRecruit",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true, location: "battlefield" } },
      effect: { kind: "playToken", token: "Recruit", count: 3, location: "here" },
    },
  ],
  keywords: [{ id: "accelerate" }],
};
