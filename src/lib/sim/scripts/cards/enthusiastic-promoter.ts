import type { CardScript } from "../schema";

/**
 * "[Backline]. When I hold, [Buff] all units here."
 */
export const ENTHUSIASTIC_PROMOTER: CardScript = {
  name: "Enthusiastic Promoter",
  abilities: [
    {
      id: "onHoldBuffHere",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: { kind: "buff", target: { type: "unit", location: "here" } },
    },
  ],
  keywords: [{ id: "backline" }],
};
