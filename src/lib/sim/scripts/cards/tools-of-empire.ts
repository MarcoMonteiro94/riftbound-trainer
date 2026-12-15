import type { CardScript } from "../schema";

/**
 * "[Empower] :rb_energy_2: (:rb_energy_2:: Empower this. Use only if not Empowered.)
 * :rb_exhaust:: Give a unit +2 :rb_might: this turn. If this is [Empowered], give that unit
 * +4 :rb_might: this turn instead."
 */
export const TOOLS_OF_EMPIRE: CardScript = {
  name: "Tools of Empire",
  abilities: [
    {
      id: "exhaustGiveMight",
      kind: "activated",
      cost: { exhaustSelf: true },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "unit" },
          {
            kind: "if",
            condition: { kind: "sourceEmpowered" },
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
    },
  ],
  keywords: [{ id: "empower", value: { energy: 2 } }],
};
