import type { CardScript } from "../schema";

/** "[Reaction]. [Repeat] :rb_energy_2:. Give a unit +2 :rb_might: this turn." */
export const FERAL_STRENGTH: CardScript = {
  name: "Feral Strength",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 2 } }],
  effect: {
    kind: "sequence",
    steps: [
      { kind: "choose", filter: { type: "unit" }, count: { exact: 1 }, bind: "target" },
      {
        kind: "giveMight",
        target: { bound: "target" },
        amount: 2,
        duration: "thisTurn",
      },
    ],
  },
};
