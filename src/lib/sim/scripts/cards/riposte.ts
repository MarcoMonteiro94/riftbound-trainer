import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a friendly unit and a spell. Counter that spell and give
 * that unit +:rb_might: equal to that spell's Energy cost this turn."
 */
export const RIPOSTE: CardScript = {
  name: "Riposte",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "choose",
        filter: { type: "spell" },
        count: { exact: 1 },
        bind: "spell",
      },
      { kind: "counter", target: { bound: "spell" } },
      {
        kind: "giveMight",
        target: { bound: "unit" },
        amount: { costOf: { bound: "spell" } },
        duration: "thisTurn",
      },
    ],
  },
};
