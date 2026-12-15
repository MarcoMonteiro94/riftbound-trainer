import type { CardScript } from "../schema";

/** "When you play me, return another friendly unit and an enemy unit to their owners' hands." */
export const BEAST_BELOW: CardScript = {
  name: "Beast Below",
  abilities: [
    {
      id: "onPlayReturnPair",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", self: false },
            count: { exact: 1 },
            bind: "friendly",
          },
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy" },
            count: { exact: 1 },
            bind: "enemy",
          },
          { kind: "returnToHand", target: { bound: "friendly" } },
          { kind: "returnToHand", target: { bound: "enemy" } },
        ],
      },
    },
  ],
};
