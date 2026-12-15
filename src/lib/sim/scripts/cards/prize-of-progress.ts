import type { CardScript } from "../schema";

/** "When you use an activated ability of a gear, give me +1 :rb_might: this turn." */
export const PRIZE_OF_PROGRESS: CardScript = {
  name: "Prize of Progress",
  abilities: [
    {
      id: "onGearAbility",
      kind: "triggered",
      trigger: { event: "abilityActivated", player: "you", filter: { type: "gear" } },
      effect: { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
    },
  ],
};
