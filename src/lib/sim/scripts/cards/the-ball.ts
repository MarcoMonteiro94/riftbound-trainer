import type { CardScript } from "../schema";

/**
 * "[Deploy]. [Ganking]. When you play or move this, choose one:
 * • Draw 1. • Deal 2 to enemy units here."
 */
export const THE_BALL: CardScript = {
  name: "The Ball",
  abilities: [
    {
      id: "onPlayChoose",
      kind: "triggered",
      trigger: { event: "cardPlayed", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "draw", amount: 1 },
          {
            kind: "deal",
            target: { type: "unit", controller: "enemy", location: "here" },
            amount: 2,
          },
        ],
      },
    },
    {
      id: "onMoveChoose",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: {
        kind: "chooseMode",
        count: 1,
        modes: [
          { kind: "draw", amount: 1 },
          {
            kind: "deal",
            target: { type: "unit", controller: "enemy", location: "here" },
            amount: 2,
          },
        ],
      },
    },
  ],
  keywords: [{ id: "deploy" }, { id: "ganking" }],
};
