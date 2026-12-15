import type { CardScript } from "../schema";

/**
 * "[Action]. Choose a battlefield where you have units. You may move up to one
 * enemy unit to that battlefield. Then give enemy units there -2 :rb_might:
 * this turn."
 */
export const MOONFALL: CardScript = {
  name: "Moonfall",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield", occupiedByUnits: "friendly" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "choose",
        filter: { type: "unit", controller: "enemy" },
        count: { upTo: 1 },
        bind: "enemy",
      },
      { kind: "move", units: { bound: "enemy" }, to: { bound: "field" } },
      {
        kind: "giveMight",
        target: { type: "unit", controller: "enemy", at: { bound: "field" } },
        amount: -2,
        duration: "thisTurn",
      },
    ],
  },
};
