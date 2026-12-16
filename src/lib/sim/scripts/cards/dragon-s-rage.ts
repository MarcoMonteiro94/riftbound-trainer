import type { CardScript } from "../schema";

/**
 * "Move an enemy unit. Then choose another enemy unit at its destination.
 * They deal damage equal to their Mights to each other."
 *
 * The second unit is chosen while resolving, after the destination is known;
 * "another" excludes the unit that moved.
 */
export const DRAGON_S_RAGE: CardScript = {
  name: "Dragon's Rage",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { exact: 1 },
        bind: "moved",
      },
      { kind: "move", units: { bound: "moved" }, to: "chosen" },
      {
        kind: "choose",
        when: "resolution",
        filter: {
          type: "unit",
          controller: "enemy",
          atLocationOf: { bound: "moved" },
          not: { in: { bound: "moved" } },
        },
        count: { exact: 1 },
        bind: "other",
      },
      { kind: "deal", target: { bound: "other" }, amount: { mightOf: { bound: "moved" } } },
      { kind: "deal", target: { bound: "moved" }, amount: { mightOf: { bound: "other" } } },
    ],
  },
};
