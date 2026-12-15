import type { CardScript } from "../schema";

/** "When you play another unit, give me +2 :rb_might: this turn." */
export const RELUCTANT_LEADER: CardScript = {
  name: "Reluctant Leader",
  abilities: [
    {
      id: "onPlayAnotherUnit",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        filter: { type: "unit", controller: "friendly", self: false },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
