import type { CardScript } from "../schema";

/**
 * "[Ambush]. When you play a card from face down, ready me and give me +1
 * :rb_might: this turn."
 */
export const EVELYNN_CONSUMING: CardScript = {
  name: "Evelynn - Consuming",
  abilities: [
    {
      id: "onPlayFromFacedownReadyAndMight",
      kind: "triggered",
      trigger: {
        event: "cardPlayed",
        player: "you",
        condition: { kind: "playOrigin", origin: "facedown" },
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
  keywords: [{ id: "ambush" }],
};
