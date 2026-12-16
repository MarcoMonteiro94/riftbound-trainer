import type { CardScript } from "../schema";

/**
 * "Give an enemy unit -2 Might this turn and a friendly unit +2 Might this
 * turn. They deal damage equal to their Mights to each other."
 */
export const REALM_OF_DEATH: CardScript = {
  name: "Realm of Death",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "enemy",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "friendly" },
        count: { exact: 1 },
        bind: "ally",
      },
      { kind: "giveMight", target: { bound: "enemy" }, amount: -2, duration: "thisTurn" },
      { kind: "giveMight", target: { bound: "ally" }, amount: 2, duration: "thisTurn" },
      {
        kind: "deal",
        target: { bound: "ally" },
        amount: { live: { mightOf: { bound: "enemy" } } },
        source: { bound: "enemy" },
      },
      {
        kind: "deal",
        target: { bound: "enemy" },
        amount: { live: { mightOf: { bound: "ally" } } },
        source: { bound: "ally" },
      },
    ],
  },
};
