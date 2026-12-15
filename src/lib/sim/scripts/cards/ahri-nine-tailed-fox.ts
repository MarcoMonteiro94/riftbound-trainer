import type { CardScript } from "../schema";

/**
 * "When an enemy unit attacks a battlefield you control, give it -1
 * :rb_might: this turn, to a minimum of 1 :rb_might:."
 */
export const AHRI_NINE_TAILED_FOX: CardScript = {
  name: "Ahri - Nine-Tailed Fox",
  abilities: [
    {
      id: "onEnemyAttackControlledBattlefield",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "attacker",
        filter: { type: "unit", controller: "enemy" },
        condition: { kind: "controlEventBattlefield", whose: "you" },
      },
      effect: {
        kind: "giveMight",
        target: { bound: "it" },
        amount: -1,
        min: 1,
        duration: "thisTurn",
      },
    },
  ],
};
