import type { CardScript } from "../schema";

/**
 * "(I enter exhausted.) When you play me, if you control 3 or more other
 * gear, draw 1." Units enter exhausted by default, so the reminder needs no
 * replacement.
 */
export const PATCHED_POROBOT: CardScript = {
  name: "Patched Porobot",
  abilities: [
    {
      id: "onPlayDrawWithThreeOtherGear",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "gear", controller: "friendly", not: { self: true } },
          compare: { op: "gte", value: 3 },
        },
      },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
