import type { CardScript } from "../schema";

/** "[Reaction]. [Repeat] :rb_energy_1::rb_rune_rainbow:. Give your Mechs +1 :rb_might: this turn." */
export const DANGER_ZONE: CardScript = {
  name: "Danger Zone",
  abilities: [],
  keywords: [{ id: "repeat", value: { energy: 1, power: ["A"] } }],
  effect: {
    kind: "giveMight",
    target: { type: "unit", controller: "friendly", tags: ["Mech"] },
    amount: 1,
    duration: "thisTurn",
  },
};
