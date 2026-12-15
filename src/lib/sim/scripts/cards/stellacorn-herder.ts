import type { CardScript } from "../schema";

/** "When I move, draw 1." */
export const STELLACORN_HERDER: CardScript = {
  name: "Stellacorn Herder",
  abilities: [
    {
      id: "onMoveDraw",
      kind: "triggered",
      trigger: { event: "unitMoved", filter: { self: true } },
      effect: { kind: "draw", amount: 1 },
    },
  ],
};
