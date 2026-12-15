import type { CardScript } from "../schema";

/** "When you play me, if you control a Poro, buff me and draw 1." */
export const PORO_HERDER: CardScript = {
  name: "Poro Herder",
  abilities: [
    {
      id: "onPlayWithPoroBuffDraw",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        filter: { self: true },
        condition: {
          kind: "count",
          filter: { type: "unit", controller: "friendly", tags: ["Poro"] },
          compare: { op: "gte", value: 1 },
        },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "buff", target: "self" },
          { kind: "draw", amount: 1 },
        ],
      },
    },
  ],
};
