import type { CardScript } from "../schema";

/**
 * "[Reaction]. Choose a battlefield. Give friendly units there +1 Might this
 * turn and enemy units there -1 Might this turn, to a minimum of 1 Might."
 */
export const SIPHON_POWER: CardScript = {
  name: "Siphon Power",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "battlefield" },
        count: { exact: 1 },
        bind: "field",
      },
      {
        kind: "giveMight",
        target: { type: "unit", controller: "friendly", at: { bound: "field" } },
        amount: 1,
        duration: "thisTurn",
      },
      {
        kind: "giveMight",
        target: { type: "unit", controller: "enemy", at: { bound: "field" } },
        amount: -1,
        duration: "thisTurn",
        min: 1,
      },
    ],
  },
};
