import type { CardScript } from "../schema";

/** "When you hold here, you may move a unit at a battlefield to its base." */
export const AMATEUR_RECITAL: CardScript = {
  name: "Amateur Recital",
  abilities: [
    {
      id: "onHoldMayMoveToBase",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", player: "you", here: true },
      optional: true,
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
};
