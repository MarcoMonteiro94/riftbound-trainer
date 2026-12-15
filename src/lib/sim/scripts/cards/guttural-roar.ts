import type { CardScript } from "../schema";

/**
 * "[Action]. Give a unit +2 :rb_might: this turn. If it's [Empowered], give it
 * +4 :rb_might: this turn instead."
 */
export const GUTTURAL_ROAR: CardScript = {
  name: "Guttural Roar",
  abilities: [],
  effect: {
    kind: "sequence",
    steps: [
      {
        kind: "choose",
        filter: { type: "unit" },
        count: { exact: 1 },
        bind: "unit",
      },
      {
        kind: "if",
        condition: { kind: "boundEmpowered", bound: "unit" },
        then: {
          kind: "giveMight",
          target: { bound: "unit" },
          amount: 4,
          duration: "thisTurn",
        },
        else: {
          kind: "giveMight",
          target: { bound: "unit" },
          amount: 2,
          duration: "thisTurn",
        },
      },
    ],
  },
};
