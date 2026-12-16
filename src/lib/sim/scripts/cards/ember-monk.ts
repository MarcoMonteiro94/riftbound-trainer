import type { CardScript } from "../schema";

/** "When you play a card from [Hidden], give me +2 :rb_might: this turn." */
export const EMBER_MONK: CardScript = {
  name: "Ember Monk",
  abilities: [
    {
      id: "onPlayFromFacedownBuff",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
      },
      effect: { kind: "giveMight", target: "self", amount: 2, duration: "thisTurn" },
    },
  ],
};
