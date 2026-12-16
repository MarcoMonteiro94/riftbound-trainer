import type { CardScript } from "../schema";

/**
 * "When a friendly unit attacks or defends alone, give it +1 :rb_might: this
 * turn." Two triggers, one per combat designation, with the `alone` filter on
 * each subject.
 */
export const MASK_OF_FORESIGHT: CardScript = {
  name: "Mask of Foresight",
  abilities: [
    {
      id: "onAttackAlone",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "attacker",
        filter: { type: "unit", controller: "friendly", alone: true },
      },
      effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
    },
    {
      id: "onDefendAlone",
      kind: "triggered",
      trigger: {
        event: "combatStarted",
        role: "defender",
        filter: { type: "unit", controller: "friendly", alone: true },
      },
      effect: { kind: "giveMight", target: { bound: "it" }, amount: 1, duration: "thisTurn" },
    },
  ],
};
