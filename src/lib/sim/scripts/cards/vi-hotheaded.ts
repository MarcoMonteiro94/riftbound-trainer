import type { CardScript } from "../schema";

/** "[Deflect]. :rb_energy_2::rb_rune_fury:: Double my Might this turn." */
export const VI_HOTHEADED: CardScript = {
  name: "Vi - Hotheaded",
  abilities: [
    {
      id: "doubleMight",
      kind: "activated",
      cost: { energy: 2, power: ["fury"] },
      effect: { kind: "double", attribute: "might", target: "self", duration: "thisTurn" },
    },
  ],
  keywords: [{ id: "deflect" }],
};
