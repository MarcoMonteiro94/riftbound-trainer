import type { CardScript } from "../schema";

/** "When I hold, you may return a unit or gear from your trash to your hand." */
export const GUARDIAN_OF_THE_PASSAGE: CardScript = {
  name: "Guardian of the Passage",
  abilities: [
    {
      id: "onHoldMayReturn",
      kind: "triggered",
      trigger: { event: "scored", method: "hold", filter: { self: true } },
      effect: {
        kind: "may",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
              filter: { type: ["unit", "gear"], zone: "trash", controller: "friendly" },
              count: { exact: 1 },
              bind: "card",
            },
            { kind: "returnToHand", target: { bound: "card" } },
          ],
        },
      },
    },
  ],
};
