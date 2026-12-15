import type { CardScript } from "../schema";

/** "When you play me, ready another friendly Mech." */
export const BUBBLE_BOT: CardScript = {
  name: "Bubble Bot",
  abilities: [
    {
      id: "onPlayReadyAnotherMech",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "choose",
            filter: {
              type: "unit",
              controller: "friendly",
              tags: ["Mech"],
              not: { self: true },
            },
            count: { exact: 1 },
            bind: "mech",
          },
          { kind: "ready", target: { bound: "mech" } },
        ],
      },
    },
  ],
};
