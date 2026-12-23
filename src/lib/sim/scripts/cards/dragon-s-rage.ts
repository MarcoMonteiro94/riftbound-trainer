import type { CardScript } from "../schema";

/**
 * "Move an enemy unit. Then do this: Choose another enemy unit at its
 * destination. They deal damage equal to their Mights to each other." (errata,
 * #1405). A Reflexive Trigger (388): the second unit is chosen as it is put on
 * the Chain, after the move, and opponents can respond before the damage.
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
        kind: "doThis",
        step: {
          kind: "sequence",
          steps: [
            {
              kind: "choose",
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
      },
    ],
  },
};
