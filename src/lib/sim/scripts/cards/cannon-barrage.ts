import type { CardScript } from "../schema";

/** "[Reaction]. Deal 2 to all enemy units in combat." */
export const CANNON_BARRAGE: CardScript = {
  name: "Cannon Barrage",
  abilities: [],
  effect: {
    kind: "deal",
    target: { type: "unit", controller: "enemy", inCombat: true },
    amount: 2,
  },
};
