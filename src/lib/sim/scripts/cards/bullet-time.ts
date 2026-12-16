import type { CardScript } from "../schema";

/**
 * "[Action]. Pay any amount of [rainbow] to deal that much damage to all enemy
 * units at a battlefield."
 */
export const BULLET_TIME: CardScript = {
  name: "Bullet Time",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "payToDo",
        cost: { payAny: { of: "power", bind: "paid" } },
        step: {
          kind: "deal",
          target: { type: "unit", controller: "enemy", at: { bound: "field" } },
          amount: { bound: "paid" },
        },
      },
    ],
  },
};
