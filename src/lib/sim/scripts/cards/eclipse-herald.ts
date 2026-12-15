import type { CardScript } from "../schema";

/** "When you stun an enemy unit, ready me and give me +1 :rb_might: this turn." */
export const ECLIPSE_HERALD: CardScript = {
  name: "Eclipse Herald",
  abilities: [
    {
      id: "onStunEnemyReadyBuffSelf",
      kind: "triggered",
      trigger: {
        event: "stunned",
        player: "you",
        filter: { type: "unit", controller: "enemy" },
      },
      effect: {
        kind: "sequence",
        steps: [
          { kind: "ready", target: "self" },
          { kind: "giveMight", target: "self", amount: 1, duration: "thisTurn" },
        ],
      },
    },
  ],
};
