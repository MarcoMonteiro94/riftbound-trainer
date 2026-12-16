import type { CardScript } from "../schema";

/**
 * "[Reaction] (Play any time, even before spells and abilities resolve.)
 * Give a friendly unit +1 :rb_might: this turn, then an additional +1
 * :rb_might: this turn if it is the only unit you control there."
 */
export const EN_GARDE: CardScript = {
  name: "En Garde",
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
      { kind: "giveMight", target: { bound: "unit" }, amount: 1, duration: "thisTurn" },
      {
        kind: "if",
        condition: {
          kind: "countAtLocation",
          atLocationOf: { bound: "unit" },
          filter: { type: "unit", controller: "friendly" },
          compare: { op: "eq", value: 1 },
        },
        then: {
          kind: "giveMight",
          target: { bound: "unit" },
          amount: 1,
          duration: "thisTurn",
        },
      },
    ],
  },
};
