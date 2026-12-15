import type { CardScript } from "../schema";

/** "When you play me, return a unit from your trash to your hand." */
export const CEMETERY_ATTENDANT: CardScript = {
  name: "Cemetery Attendant",
  abilities: [
    {
      id: "onPlayReturn",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: { type: "unit", controller: "friendly", zone: "trash" },
            count: { exact: 1 },
            bind: "unit",
          },
          { kind: "returnToHand", target: { bound: "unit" } },
        ],
      },
    },
  ],
};
