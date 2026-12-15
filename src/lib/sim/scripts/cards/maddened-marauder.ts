import type { CardScript } from "../schema";

/** "[Tank]. When you play me, move a unit from a battlefield to its base." Any unit, either side. */
export const MADDENED_MARAUDER: CardScript = {
  name: "Maddened Marauder",
  abilities: [
    {
      id: "onPlayMoveToBase",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", location: "battlefield" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "move", units: { bound: "unit" }, to: { baseOf: { bound: "unit" } } },
        ],
      },
    },
  ],
  keywords: [{ id: "tank" }],
};
