import type { CardScript } from "../schema";

/**
 * "[Action] (Play on your turn or in showdowns.) Give a friendly unit
 * +1 :rb_might: this turn and [Stun] an enemy unit at its location." The
 * friendly unit is chosen first; the enemy must be at the Location of that
 * bound unit (`atLocationOf`). ([Action] comes from the printed card.)
 */
export const HEROIC_CHARGE: CardScript = {
  name: "Heroic Charge",
  abilities: [],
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
        kind: "giveMight",
        target: { bound: "friendly" },
        amount: 1,
        duration: "thisTurn",
      },
      {
        kind: "choose",
        filter: {
          type: "unit",
          controller: "enemy",
          atLocationOf: { bound: "friendly" },
        },
        count: { exact: 1 },
        bind: "enemy",
      },
      { kind: "stun", target: { bound: "enemy" } },
    ],
  },
};
