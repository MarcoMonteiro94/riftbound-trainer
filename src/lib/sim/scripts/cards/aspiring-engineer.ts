import type { CardScript } from "../schema";

/** "When you play me, return a gear from your trash to your hand." */
export const ASPIRING_ENGINEER: CardScript = {
  name: "Aspiring Engineer",
  abilities: [
    {
      id: "onPlayReturnGear",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "gear", controller: "friendly", zone: "trash" },
            count: { exact: 1 },
            bind: "gear",
          },
          { kind: "returnToHand", target: { bound: "gear" } },
        ],
      },
    },
  ],
};
