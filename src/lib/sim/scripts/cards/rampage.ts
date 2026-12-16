import type { CardScript } from "../schema";

/**
 * "As you play this, you may pay [body] as an additional cost. Choose a
 * friendly unit and an enemy unit. If you paid the additional cost, give the
 * friendly unit +2 Might this turn. They deal damage equal to their Mights to
 * each other."
 */
export const RAMPAGE: CardScript = {
  name: "Rampage",
  abilities: [],
  additionalCosts: [{ id: "body", optional: true, cost: { power: ["body"] } }],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "friendly",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "if",
        condition: { kind: "paidAdditional", id: "body" },
        then: {
          kind: "giveMight",
          target: { bound: "friendly" },
          amount: 2,
          duration: "thisTurn",
        },
      },
      {
        kind: "deal",
        target: { bound: "enemy" },
        amount: { live: { mightOf: { bound: "friendly" } } },
      },
      {
        kind: "deal",
        target: { bound: "friendly" },
        amount: { live: { mightOf: { bound: "enemy" } } },
      },
    ],
  },
};
