import type { CardScript } from "../schema";

/**
 * "[Reaction]. When you play me, heal your units here, then move up to one enemy
 * unit from here to its base."
 */
export const JANNA_SAVIOR: CardScript = {
  name: "Janna - Savior",
  abilities: [
    {
      id: "onPlayHealAndMoveEnemy",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "sequence",
        steps: [
          {
            kind: "heal",
            target: { type: "unit", controller: "friendly", location: "here" },
          },
          {
            kind: "choose",
            filter: { type: "unit", controller: "enemy", location: "here" },
            count: { upTo: 1 },
            bind: "enemy",
          },
          {
            kind: "move",
            units: { bound: "enemy" },
            to: { baseOf: { bound: "enemy" } },
          },
        ],
      },
    },
  ],
};
