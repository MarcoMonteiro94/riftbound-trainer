import type { CardScript } from "../schema";

/**
 * "[Reaction]. Give a unit +2 :rb_might: this turn and another unit -2 :rb_might: this turn."
 * The second choice excludes the first (`in` over the bound target, 355.9).
 */
export const DEFIANT_DANCE: CardScript = {
  name: "Defiant Dance",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "boosted" },
      { kind: "giveMight", target: { bound: "boosted" }, amount: 2, duration: "thisTurn" },
      {
        kind: "choose",
        filter: { type: "unit", not: { in: { bound: "boosted" } } },
        count: { exact: 1 },
        bind: "weakened",
      },
      { kind: "giveMight", target: { bound: "weakened" }, amount: -2, duration: "thisTurn" },
    ],
  },
};
