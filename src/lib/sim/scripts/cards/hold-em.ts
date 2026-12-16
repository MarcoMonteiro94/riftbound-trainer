import type { CardScript } from "../schema";

/**
 * "[Action]. This costs [2] less if you've played a unit or gear to a
 * battlefield this turn. Give a unit +3 :rb_might: this turn."
 */
export const HOLD_EM: CardScript = {
  name: "Hold 'Em",
  abilities: [
    {
      id: "costsLessIfPlayedToBattlefield",
      kind: "passive",
      condition: { kind: "playedToBattlefieldThisTurn", whose: "you" },
      effects: [
        {
          affects: "self",
          op: { kind: "modifyCost", discount: { amount: 2 } },
          duration: "whileSourceOnBoard",
        },
      ],
    },
  ],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
      { kind: "giveMight", target: { bound: "unit" }, amount: 3, duration: "thisTurn" },
    ],
  },
};
